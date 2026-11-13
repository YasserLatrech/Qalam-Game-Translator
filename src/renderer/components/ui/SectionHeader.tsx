import React from 'react';

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  titleAccessory?: React.ReactNode;
  leadingAccessory?: React.ReactNode;
  trailingAccessory?: React.ReactNode;
}

/**
 * Standardized Bento panel header ensuring uniform title hierarchy and spacing.
 */
export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  titleAccessory,
  leadingAccessory,
  trailingAccessory
}) => (
  <div className="panel-head">
    <div className="panel-head-lead">
      {leadingAccessory}
      <div style={{ minWidth: 0 }}>
        <div className="panel-head-title-row">
          <h2 className="panel-title">{title}</h2>
          {titleAccessory}
        </div>
        {subtitle && <p className="panel-subtitle">{subtitle}</p>}
      </div>
    </div>
    {trailingAccessory}
  </div>
);
