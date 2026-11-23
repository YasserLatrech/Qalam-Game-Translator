import React from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  label: string;
  size?: 'md' | 'sm';
  onToggle: () => void;
}

/**
 * Tactile accessible switch control matching the studio workbench tokens.
 */
export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  label,
  size = 'md',
  onToggle
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    className={`ag-switch ${size === 'sm' ? 'ag-switch--sm' : ''} ${checked ? 'checked' : ''}`}
    onClick={onToggle}
  >
    <span className="ag-switch-thumb" />
  </button>
);
