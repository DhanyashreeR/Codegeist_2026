import React from 'react';

export function Modal({ title, children, footer, onClose, wide = false }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <header><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={onClose}>×</button></header>
      <div className="modal-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </section>
  </div>;
}
