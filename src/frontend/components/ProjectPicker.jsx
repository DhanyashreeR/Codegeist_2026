import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

const projectLabel = project => project.key ? `${project.name} (${project.key})` : project.name;

export function ProjectPicker({
  projects,
  selectedIds,
  onChange,
  className = '',
  id = undefined,
  invalid = false,
  describedBy = undefined,
  placeholder = 'Select project/s',
  inputLabel = 'Select projects',
  availableLabel = 'Available projects',
  emptyLabel = 'No Jira projects available',
  itemLabel = projectLabel,
}) {
  const root = useRef(null);
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const generatedId = useId();
  const inputId = id || generatedId;
  const listId = `${inputId}-options`;
  // Preserve the user's selection order when adding and removing chips.
  const selected = selectedIds.map(id => projects.find(project => project.id === id)).filter(Boolean);
  const options = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return projects.filter(project => !selectedIds.includes(project.id) && (!needle || itemLabel(project).toLowerCase().includes(needle)));
  }, [projects, query, selectedIds, itemLabel]);
  const activeOption = Math.min(activeIndex, Math.max(0, options.length - 1));

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${activeOption}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeOption, listId]);

  useEffect(() => {
    const close = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  function choose(projectId) {
    onChange([...selectedIds, projectId]);
    setQuery('');
    setActiveIndex(0);
    setOpen(true);
    requestAnimationFrame(() => input.current?.focus());
  }

  function remove(projectId) {
    onChange(selectedIds.filter(id => id !== projectId));
  }

  return <div ref={root} className={`project-combobox ${open ? 'open' : ''} ${invalid ? 'invalid' : ''} ${className}`}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <div className="project-control" onClick={() => { setOpen(true); input.current?.focus(); }}>
      <div className="project-values">
        {selected.map(project => <span className="project-chip" key={project.id}><span className="project-chip-label" title={itemLabel(project)}>{itemLabel(project)}</span><button type="button" aria-label={`Remove ${itemLabel(project)}`} onClick={event => { event.stopPropagation(); remove(project.id); }}>×</button></span>)}
        <input id={inputId} ref={input} value={query} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && options.length ? `${listId}-${activeOption}` : undefined}
          aria-invalid={invalid || undefined} aria-describedby={describedBy} aria-label={id ? undefined : inputLabel}
          autoComplete="off" placeholder={selected.length ? '' : placeholder} onFocus={() => setOpen(true)}
          onChange={event => { setQuery(event.target.value); setActiveIndex(0); setOpen(true); }}
          onKeyDown={event => {
            if (event.key === 'Escape') setOpen(false);
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
              setActiveIndex(open ? Math.max(0, Math.min(options.length - 1, activeOption + (event.key === 'ArrowDown' ? 1 : -1))) : 0);
            }
            if (event.key === 'Enter') { event.preventDefault(); if (open && options[activeOption]) choose(options[activeOption].id); else setOpen(true); }
            if (event.key === 'Backspace' && !query && selectedIds.length) remove(selectedIds[selectedIds.length - 1]);
          }}/>
      </div>
      {selectedIds.length > 0 && <button type="button" className="project-clear" aria-label={`Clear ${inputLabel.toLowerCase()}`} onClick={event => { event.stopPropagation(); onChange([]); setQuery(''); setActiveIndex(0); }}>×</button>}
      <button type="button" className="project-chevron" aria-label="Toggle project list" aria-expanded={open} aria-controls={listId} onClick={event => { event.stopPropagation(); if (!open) input.current?.focus(); setOpen(!open); }}>⌄</button>
    </div>
    {open && <div id={listId} className="project-options" role="listbox" aria-label={availableLabel} aria-multiselectable="true">
      {options.length === 0
        ? <div className="project-no-options">{projects.length ? 'No matching options' : emptyLabel}</div>
        : options.map((project, index) => <button type="button" id={`${listId}-${index}`} tabIndex={-1} className={index === activeOption ? 'focused' : ''} role="option" aria-selected="false" key={project.id} onMouseDown={event => event.preventDefault()} onClick={() => choose(project.id)}>{itemLabel(project)}</button>)}
    </div>}
  </div>;
}
