import React from 'react';

interface KbdBadgeProps {
  shortcut: string;
}

/**
 * Renders a keyboard shortcut badge locked in LTR isolation inside RTL layouts.
 */
export const KbdBadge: React.FC<KbdBadgeProps> = ({ shortcut }) => (
  <span className="kbd-badge">
    <bdi dir="ltr">{shortcut}</bdi>
  </span>
);
