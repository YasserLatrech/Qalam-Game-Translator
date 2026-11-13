import React from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  label: string;
  onToggle: () => void;
}

/**
 * Tactile accessible switch control matching the studio workbench tokens.
 */
export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  label,
  onToggle
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    className={`ag-switch ${checked ? 'checked' : ''}`}
    onClick={onToggle}
  >
    <span className="ag-switch-thumb" />
  </button>
);
