import React from 'react';

export function Field({ id, label, error = undefined, help = undefined, children, className = '' }) {
  // Keep action buttons inside compound controls outside the label element.
  // The explicit label still focuses the control identified by the field id.
  return <div className={`field ${className}`}>
    <label className="field-label" htmlFor={id}>{label}</label>
    <div className="field-content">
      {children}
      {help && <span className="field-help" id={`${id}-help`}>{help}</span>}
      {error && <span className="field-error" id={`${id}-error`}>{error}</span>}
    </div>
  </div>;
}

export function SelectField({ id, value, options, onChange, disabled = false, placeholder = undefined }) {
  return <select id={id} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
    {placeholder !== undefined && <option value="">{placeholder}</option>}
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}

export const choices = (...values) => values.map(value => ({ label: value[0].toUpperCase() + value.slice(1), value }));
