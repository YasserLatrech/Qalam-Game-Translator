import { useEffect, useRef, useState } from 'react';
import type { VoiceAudioPayload } from '../../shared/types';

/**
 * Manages studio-mastered HTML5 + WebAudio Arabic voice playback
 * (190Hz chest warmth shelf, 5.8kHz sibilance de-esser, 11.5kHz silk rolloff)
 * with gapless multi-clause queue sequencing.
 */
export function useVoiceMasteringPlayer(): { isSpeaking: boolean } {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioQueueRef = useRef<VoiceAudioPayload[]>([]);
  const activeUtteranceRootIdRef = useRef<string | null>(null);
  const finishedUtteranceRootIdRef = useRef<string | null>(null);

  useEffect(() => {
    let audioCtx: AudioContext | null = null;
    let masteringInput: BiquadFilterNode | null = null;
    let currentSourceNode: MediaElementAudioSourceNode | null = null;

    const ensureStudioMasteringInput = (): {
      ctx: AudioContext;
      input: BiquadFilterNode;
    } | null => {
      try {
        if (!audioCtx) {
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (!Ctx) return null;
          audioCtx = new Ctx();

          // +2.2dB gentle chest warmth at 190Hz
          const warmth = audioCtx.createBiquadFilter();
          warmth.type = 'lowshelf';
          warmth.frequency.value = 190;
          warmth.gain.value = 2.2;

          // -2.5dB silk de-esser at 5.8kHz to remove digital sibilance on 'س/ص/ش'
          const deEsser = audioCtx.createBiquadFilter();
          deEsser.type = 'peaking';
          deEsser.frequency.value = 5800;
          deEsser.Q.value = 1.25;
          deEsser.gain.value = -2.5;

          // Smooth 11.5kHz studio ribbon rolloff
          const silkTop = audioCtx.createBiquadFilter();
          silkTop.type = 'lowpass';
          silkTop.frequency.value = 11500;
          silkTop.Q.value = 0.7;

          warmth.connect(deEsser);
          deEsser.connect(silkTop);
          silkTop.connect(audioCtx.destination);
          masteringInput = warmth;
        }
        if (audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => undefined);
        }
        return masteringInput ? { ctx: audioCtx, input: masteringInput } : null;
      } catch {
        return null;
      }
    };

    const disconnectCurrentSource = () => {
      if (currentSourceNode) {
        try {
          currentSourceNode.disconnect();
        } catch {
          // ignore cleanup disconnect
        }
        currentSourceNode = null;
      }
    };

    const stopCurrentAudio = () => {
      audioQueueRef.current = [];
      activeUtteranceRootIdRef.current = null;
      finishedUtteranceRootIdRef.current = null;
      const prev = audioRef.current;
      if (prev) {
        audioRef.current = null;
        if (!prev.paused && prev.volume > 0.05) {
          prev.volume = Math.max(0, prev.volume * 0.25);
          const nodeToFree = currentSourceNode;
          currentSourceNode = null;
          setTimeout(() => {
            prev.pause();
            prev.src = '';
            try {
              nodeToFree?.disconnect();
            } catch {
              // ignore cleanup disconnect
            }
          }, 28);
        } else {
          prev.pause();
          prev.src = '';
          disconnectCurrentSource();
        }
      } else {
        disconnectCurrentSource();
      }
      setIsSpeaking(false);
    };

    const playSinglePayload = (payload: VoiceAudioPayload) => {
      disconnectCurrentSource();
      const mime = payload.mimeType ?? 'audio/mpeg';
      const audio = new Audio(`data:${mime};base64,${payload.audioBase64}`);
      audio.volume = Math.max(0, Math.min(1, payload.volume));

      const chain = ensureStudioMasteringInput();
      if (chain && chain.ctx.state === 'running') {
        try {
          currentSourceNode = chain.ctx.createMediaElementSource(audio);
          currentSourceNode.connect(chain.input);
        } catch {
          currentSourceNode = null;
        }
      }

      audioRef.current = audio;
      setIsSpeaking(true);

      const playNextOrFinish = () => {
        if (audioRef.current !== audio) return;
        disconnectCurrentSource();
        const nextQueued = audioQueueRef.current.shift();
        if (nextQueued) {
          playSinglePayload(nextQueued);
        } else {
          finishedUtteranceRootIdRef.current = activeUtteranceRootIdRef.current;
          audioRef.current = null;
          activeUtteranceRootIdRef.current = null;
          setIsSpeaking(false);
        }
      };

      audio.onended = playNextOrFinish;
      audio.onerror = playNextOrFinish;

      void audio.play().catch(() => {
        playNextOrFinish();
      });
    };

    const unlockAudioContext = () => {
      const chain = ensureStudioMasteringInput();
      if (chain && chain.ctx.state === 'suspended') {
        void chain.ctx.resume().catch(() => undefined);
      }
    };
    window.addEventListener('pointerdown', unlockAudioContext, { passive: true });
    window.addEventListener('keydown', unlockAudioContext, { passive: true });

    const unsubSpeak = window.qalamApi.onVoiceAudio((payload) => {
      if (payload.append) {
        const activeRoot = activeUtteranceRootIdRef.current;
        const finishedRoot = finishedUtteranceRootIdRef.current;
        if (
          activeRoot &&
          payload.id.startsWith(`${activeRoot}-part`) &&
          audioRef.current &&
          !audioRef.current.paused
        ) {
          if (!audioQueueRef.current.some((item) => item.id === payload.id)) {
            audioQueueRef.current.push(payload);
          }
          return;
        }
        // Rescue part2 if clause 1 already finished cleanly milliseconds before clause 2 arrived
        if (finishedRoot && payload.id.startsWith(`${finishedRoot}-part`)) {
          finishedUtteranceRootIdRef.current = null;
          activeUtteranceRootIdRef.current = finishedRoot;
          playSinglePayload(payload);
          return;
        }
        return;
      }

      if (payload.id && activeUtteranceRootIdRef.current === payload.id) {
        return;
      }
      stopCurrentAudio();
      activeUtteranceRootIdRef.current = payload.id || null;
      playSinglePayload(payload);
    });

    const unsubStop = window.qalamApi.onVoiceStop(() => {
      stopCurrentAudio();
    });

    return () => {
      window.removeEventListener('pointerdown', unlockAudioContext);
      window.removeEventListener('keydown', unlockAudioContext);
      unsubSpeak();
      unsubStop();
      stopCurrentAudio();
      if (audioCtx) {
        void audioCtx.close().catch(() => undefined);
        audioCtx = null;
      }
    };
  }, []);

  return { isSpeaking };
}
