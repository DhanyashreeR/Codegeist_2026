import {Assistant} from '../features/Assistant.jsx';
import {Navigation,Overview} from './Navigation.jsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {Explorer} from '../features/Explorer.jsx';
import { invoke, view } from '@forge/bridge';
import {Assets} from '../features/Assets.jsx';
import { RuleForm } from '../features/rules/RuleForm.jsx';
import { RulesPage } from '../features/rules/RulesPage.jsx';
import { AuditLogPage } from '../features/logs/AuditLogPage.jsx';
import { ProcessLogPage } from '../features/logs/ProcessLogPage.jsx';
import { ConfigurationPage } from '../features/configuration/ConfigurationPage.jsx';
import { PAGE_ROUTES, pageFromPathname } from './routes.js';

const upsertRule = (rules, rule) => rules.some(item => item.id === rule.id)
  ? rules.map(item => item.id === rule.id ? rule : item)
  : [...rules, rule];

const favorites=payload=>invoke('archiva:favorites',payload);
export function AcaApp({ client }) {
  const [access, setAccess] = useState(/** @type {any} */ (null));
  const [catalog, setCatalog] = useState();
  const [rules, setRules] = useState([]);
  const [audit, setAudit] = useState([]);
  const [processes, setProcesses] = useState([]);
  const [configuration, setConfiguration] = useState(/** @type {any} */ (null));
  const [configurationAudit, setConfigurationAudit] = useState([]);
  const [editor, setEditor] = useState(null);
  const [page, setPage] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pendingDraft=useRef(null);
  const historyRef = useRef(null);

  const refresh = useCallback(async () => {
    const nextAccess = await client.access();
    const [nextCatalog, nextRules, nextAudit, nextProcesses, nextConfiguration, nextConfigurationAudit] = await Promise.all([
      client.catalog(nextAccess), client.rules(), client.audit(), client.processes(),
      nextAccess.canConfigure
        ? client.configuration()
        : Promise.resolve({ recentExecutionCount: nextAccess.recentExecutionCount }),
      nextAccess.canConfigure ? client.configurationAudit() : Promise.resolve([]),
    ]);
    setAccess(nextAccess);
    setCatalog(nextCatalog);
    setRules(nextRules);
    setAudit(nextAudit);
    setProcesses(nextProcesses);
    setConfiguration(nextConfiguration);
    setConfigurationAudit(nextConfigurationAudit);
  }, [client]);

  useEffect(() => {
    void refresh().catch(reason => setError(reason instanceof Error ? reason.message : 'Unable to load Archiva.'));
  }, [refresh]);

  useEffect(() => {
    if (!access || busy || editor || !['overview','rules','process','audit','explorer','attachments','favorites'].includes(page)) return;
    let stopped = false, loading = false;
    const timer = setInterval(async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const [next, logs, changes] = await Promise.all([client.rules(), client.processes(), page === 'audit' ? client.audit() : Promise.resolve(null)]);
        if (!stopped) {
          setRules(next); setProcesses(logs);
          if (changes) setAudit(changes);
        }
      } catch { if (!stopped) setError('Cannot refresh execution status. Check your connection.'); }
      finally { loading = false; }
    }, 10000);
    return () => { stopped = true; clearInterval(timer); };
  }, [access, busy, client, editor, page]);

  const editorRule = useMemo(() => editor === 'new' ? undefined : editor, [editor]);

  const activatePage = useCallback((nextPage) => {
    setPage(nextPage);
    setEditor(nextPage==='rules'?pendingDraft.current:null);
    pendingDraft.current=null;
    setNotice('');
    if (nextPage === 'explorer' || nextPage === 'process' || nextPage === 'rules') {
      void client.processes().then(setProcesses).catch(reason => setError(reason instanceof Error ? reason.message : 'Unable to load process logs.'));
    }
  }, [client]);

  useEffect(() => {
    let mounted = true;
    let stopListening = () => {};

    // Forge owns the host URL, so its history bridge must be used instead of
    // window.history. Listening also handles Jira sidebar clicks and back/forward.
    void view.createHistory().then(history => {
      if (!mounted) return;
      historyRef.current = history;
      activatePage(pageFromPathname(history.location.pathname));
      stopListening = history.listen(location => {
        activatePage(pageFromPathname(location.pathname));
      });
    }).catch(reason => {
      if (mounted) setError(reason instanceof Error ? reason.message : 'Unable to initialize Archiva page navigation.');
    });

    return () => {
      mounted = false;
      stopListening();
      historyRef.current = null;
    };
  }, [activatePage]);

  const showPage = useCallback((nextPage) => {
    const history = historyRef.current;
    const route = PAGE_ROUTES[nextPage];
    if (history && route && history.location.pathname !== route) {
      history.push(route);
      return;
    }
    activatePage(nextPage);
  }, [activatePage]);

  useEffect(() => {
    if (!access || access.canConfigure || page !== 'configuration') return;
    setError('Jira Site Admin or Jira Administrator permission is required for Archiva Configuration.');
  }, [access, page]);

  function applyChange(result, remove = false) {
    setRules(current => remove ? current.filter(rule => rule.id !== result.rule.id) : upsertRule(current, result.rule));
    if (result.audit) setAudit(current => [result.audit, ...current]);
  }

  async function change(action, message, remove = false) {
    setBusy(true);
    setError('');
    try {
      const result = await action();
      applyChange(result, remove);
      setNotice(message);
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The change could not be completed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(draft, id, dryRun = false) {
    setBusy(true);
    setError('');
    try {
      const result = await client.save(draft, id);
      applyChange(result);
      setEditor(null);
      setNotice(id ? 'Rule updated.' : 'Rule created.');
        if (dryRun) {
          try {
            const queued = await client.requestRun(result.rule.id, result.rule.revision, true);
            applyChange(queued);
            setNotice('Rule saved. Dry run queued in Activity.');
          } catch (reason) {
            setNotice('Rule saved.');
            setError('Could not confirm the dry run. Check Activity. ' + (reason.message || ''));
          }
        }
    } finally {
      setBusy(false);
    }
  }

  async function saveConfiguration(draft) {
    setBusy(true);
    setError('');
    try {
      const saved = await client.saveConfiguration(draft);
      const { audit: savedAudit, ...settings } = saved;
      setConfiguration(settings);
      if (savedAudit) setConfigurationAudit(current => [savedAudit, ...current]);
      setNotice('Configuration saved.');
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Configuration could not be saved.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return <div className="aca-shell archiva">
    <Navigation page={page} go={showPage} editing={!!editor} admin={access?.canConfigure}/>
    <div className="arch-main">
    {access&&<Assistant page={page} editing={!!editor} onReview={draft=>{
      if(page==='rules')setEditor(draft);
      else{pendingDraft.current=draft;showPage('rules')}
    }}/>}
    {['process','audit'].includes(page)&&<div className="arch-activity">{[['process','Process log'],['audit','Audit log']].map(([id,label])=><button key={id} className={page===id?'active':''} onClick={()=>showPage(id)}>{label}</button>)}</div>}

    {error && <div className="message error"><div><strong>Unable to complete the request</strong><p>{error}</p></div><button onClick={() => { setError(''); void refresh().catch(reason => setError(String(reason))); }}>Retry</button></div>}
    {notice && !editor && <div className="message success"><span>{notice}</span><button className="link-button" onClick={() => setNotice('')}>Dismiss</button></div>}

    {!access || !catalog || !configuration
      ? <main className="loading"><span className="spinner"/><span>Loading Archiva…</span></main>
      : page==='assets'?<Assets catalog={catalog}/>
      : page === 'overview' ? <Overview catalog={catalog} rules={rules} processes={processes} go={showPage}/>
      : ['explorer','attachments','favorites'].includes(page) ? <Explorer key={page} mode={page} favorites={favorites} processes={processes} artifact={payload=>invoke('vault:artifact',payload)}/>
      : page === 'rules'
        ? <RulesPage rules={rules} executions={processes} executionLimit={configuration.recentExecutionCount} catalog={catalog} busy={busy} onCreate={() => { setNotice(''); setEditor('new'); }} onEdit={setEditor}
            manualExecutionEnabled={access.manualRuleExecutionEnabled} dryRunEnabled={access.dryRunExecutionEnabled}
            onDelete={rule => change(() => client.remove(rule.id, rule.revision), 'Rule deleted.', true)}
            onToggle={rule => change(() => client.setEnabled(rule.id, !rule.enabled, rule.revision), 'Rule status updated.')}
            onRun={(rule, dryRun) => change(() => client.requestRun(rule.id, rule.revision, dryRun), dryRun ? 'Dry run queued on Forge. Check Process Log for results.' : 'Archive queued on Forge. Expand the run in Process Log to download the ZIP.')}
            editorContent={editor ? <RuleForm allowDryRun={access.manualRuleExecutionEnabled && access.dryRunExecutionEnabled} defaultPath={configuration.fileSharePath} rule={editorRule} catalog={catalog} onSave={save} onCancel={() => setEditor(null)} onCheckIssues={client.checkIssues}/> : undefined}/>
        : page === 'configuration'
          ? access.canConfigure
            ? <ConfigurationPage configuration={configuration} rules={rules} auditEntries={configurationAudit} busy={busy} onSave={saveConfiguration}/>
            : <main className="loading"><span>You do not have permission to open Archiva Configuration.</span></main>
          : <main className="log-background">{page === 'process'
            ? <ProcessLogPage entries={processes} catalog={catalog} loadDetails={client.executionDetails}/>
            : <AuditLogPage entries={audit} catalog={catalog}/>}</main>}
  </div></div>;
}
