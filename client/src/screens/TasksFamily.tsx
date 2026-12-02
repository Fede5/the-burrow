import { useCallback, useEffect, useRef, useState } from 'react';
import { api, isRefusal, type TasksFamilyPayload } from '../api.ts';
import { TASK_PART_LABEL, taskDayLabel, type TaskTransport } from '../tasks-client.ts';
import { TaskFamilyDialog } from './TaskFamilyDialog.tsx';
import { DeskMasthead } from '../desk-head.tsx';
import { back } from '../navigation.ts';
import '../tasks.css';

type FamilyGirl = TasksFamilyPayload['lists'][number];
type FamilyParts = FamilyGirl['zones'][number]['parts'];
type EditTask = (person: FamilyGirl, taskId: string, row: HTMLButtonElement) => void;
function PartStates({ parts }: { parts: FamilyParts }) {
  return <span className="tasks-family-parts">{parts.map(({ part, state }) => <span key={part} aria-label={`${TASK_PART_LABEL[part]}: ${state === 'done' ? 'hecha' : state === 'sent_back' ? 'devuelta' : 'todavía no'}`}>
    {state === 'done' ? '✓' : state === 'sent_back' ? '↩' : '□'} {TASK_PART_LABEL[part]}{state === 'sent_back' ? ' · devuelta' : ''}
  </span>)}</span>;
}
function FamilyCard({ girl, go, onEdit }: { girl: FamilyGirl; go: (href: string) => void; onEdit?: EditTask }) {
  const finished = girl.total > 0 && girl.done === girl.total;
  const href = `/tasks/keeper?user=${encodeURIComponent(girl.id)}`;
  return <article className="card tasks-family-card">
    <a className="tasks-family-person" href={href} aria-label={`Abrir la página de adultos de ${girl.name}`} onClick={event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); go(href);
  }}>
      <span className="tasks-family-glyph" aria-hidden="true">{girl.glyph}</span><h2>{girl.name}</h2><span className="tasks-family-count">{girl.done} de {girl.total} hechas <span aria-hidden="true">›</span></span>
    </a>
    {!girl.total ? <p className="tasks-family-finished">Hoy no hay nada para hacer</p> : finished ? <p className="tasks-family-finished">✓ Todo listo por hoy</p> : null}
    {girl.habits.length ? <section className="tasks-family-section" aria-label={`Hábitos de ${girl.name}`}><h3 className="label">Hábitos</h3><ul>{girl.habits.map(habit => <li key={habit.id}>
      {/* A habit another module keeps (the Remembrall task) is not a task to edit: its row opens that module. */}
      <button type="button" className="tasks-family-row" data-task-id={habit.id} aria-label={habit.href ? `Abrir ${habit.name}` : `Editar ${habit.name} de ${girl.name}`} onClick={event=>habit.href ? go(habit.href) : onEdit?.(girl,habit.id,event.currentTarget)}>
        <span className="tasks-family-task"><span>{habit.name}</span></span>
        {habit.streak > 0 ? <span className="tasks-family-streak" aria-label={`racha de ${habit.streak} ${habit.streak === 1 ? 'día' : 'días'}`}>🔥 {habit.streak} {habit.streak === 1 ? 'día' : 'días'}</span> : <span className="tasks-family-no-streak">todavía sin racha</span>}
        <PartStates parts={habit.parts}/>
      </button>
    </li>)}</ul></section> : null}
    {!finished && girl.zones.length ? <section className="tasks-family-section" aria-label={`Zonas de ${girl.name}`}><h3 className="label">Zonas</h3><ul>{girl.zones.map(zone => <li key={zone.id}><button type="button" className="tasks-family-row" data-task-id={zone.id} aria-label={`Editar ${zone.name} de ${girl.name}`} onClick={event=>onEdit?.(girl,zone.id,event.currentTarget)}><span className="tasks-family-task">{zone.name.replace(/ zone$/i,'')}</span><PartStates parts={zone.parts}/></button></li>)}</ul></section> : null}
    {!finished && girl.open.length ? <section className="tasks-family-section" aria-label={`Tareas abiertas de ${girl.name}`}><h3 className="label">Abiertas</h3><ul>{girl.open.map(item => <li className="tasks-family-open" key={`${item.id}:${item.part}`}>
      <button type="button" className="tasks-family-row tasks-family-open-row" data-task-id={item.id} aria-label={`Editar ${item.name} · ${TASK_PART_LABEL[item.part]} de ${girl.name}`} onClick={event=>onEdit?.(girl,item.id,event.currentTarget)}><span aria-hidden="true">{item.sent_back ? '↩' : '□'}</span><span>{item.name}<small>{TASK_PART_LABEL[item.part]}{item.sent_back ? ' · devuelta' : ''}</small></span></button>
    </li>)}</ul></section> : null}
  </article>;
}
function familyDayLine(family: TasksFamilyPayload) {
  return `${taskDayLabel(family.day)} · ahora: ${TASK_PART_LABEL[family.current_part]}`;
}
export function TasksFamilyView({ family, go, onEdit }: { family: TasksFamilyPayload; go: (href: string) => void; onEdit?: EditTask }) {
  return <section className="tasks-family" aria-label="Listas de tareas de la familia">
    <header className="tasks-family-heading"><p className="tasks-sub">Tocá una tarea para cambiarla, o un nombre para ver la lista completa.</p></header>
    <div className="tasks-family-cards">{family.lists.map(girl => <FamilyCard key={girl.id} girl={girl} go={go} onEdit={onEdit}/>)}</div>
  </section>;
}
export function TasksFamily({ go, request = api.tasksRequest }: { go: (href: string) => void; request?: TaskTransport }) {
  const [family, setFamily] = useState<TasksFamilyPayload | null>(null), [problem, setProblem] = useState('');
  const [editing,setEditing] = useState<{person:FamilyGirl;taskId:string}|null>(null);
  const mounted=useRef(false),generation=useRef(0),opener=useRef<{row:HTMLButtonElement;header:HTMLElement|null;taskId:string}|null>(null);
  useEffect(()=>{if(!editing&&opener.current){const {row,header,taskId}=opener.current;const replacement=[...header?.closest('article')?.querySelectorAll<HTMLElement>('.tasks-family-row')??[]].find(button=>button.isConnected&&button.dataset.taskId===taskId);const target=row.isConnected?row:replacement??(header?.isConnected?header:document.querySelector<HTMLElement>('.tasks-family-content > button'));target?.focus();opener.current=null;}},[editing]);
  const load=useCallback(async()=>{
    const seq=++generation.current;
    try {const value=await request<TasksFamilyPayload>('/family');if(mounted.current&&seq===generation.current){setFamily(value);setProblem('');}}
    // A failed re-read (the minute poll included) keeps the lists on screen under its line; a refused one takes them down (ISC-102, ISC-94).
    catch(error){if(mounted.current&&seq===generation.current){if(isRefusal(error))setFamily(null);setProblem(error instanceof Error?error.message:'No se pudieron abrir las listas de la familia.');}throw error;}
  },[request]);
  useEffect(() => {
    mounted.current=true;
    const refresh=()=>{void load().catch(()=>{});};refresh();
    const timer = setInterval(refresh, 60000), visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { mounted.current=false;generation.current++;clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [load]);
  return <div className="tasks-page tasks-family-page">
    {/* The desk keeps its head (Tasks / Family lists · the day); the phone's shorter pair keeps its subline on one line. One is visible at each width (phone pass 2026-11-01). */}
    <div className="desk-only"><DeskMasthead heading="Listas de la familia" title="Tareas" sub={family ? `Listas de la familia · ${familyDayLine(family)}` : 'Listas de la familia'}/></div>
    <div className="touch-only"><DeskMasthead heading="Listas de la familia" title="Listas de la familia" sub={family ? familyDayLine(family) : undefined}/></div>
    <div className="tasks-family-content" inert={!!editing}>
      <button className="btn tasks-ground-button tasks-back" onClick={() => back('/tasks', go)}>‹ Volver a Tareas</button>
      {problem ? <p className="tasks-message" role="alert">{problem}</p> : null}
      {family ? <TasksFamilyView family={family} go={go} onEdit={(person,taskId,row)=>{opener.current={row,header:row.closest('article')?.querySelector<HTMLElement>('.tasks-family-person')??null,taskId};setEditing({person,taskId});}}/> : problem ? null : <p role="status">Abriendo las listas de la familia…</p>}
    </div>
    {editing?<TaskFamilyDialog key={`${editing.person.id}:${editing.taskId}`} person={editing.person} taskId={editing.taskId} request={request} onChange={load} onClose={()=>setEditing(null)}/>:null}
  </div>;
}
