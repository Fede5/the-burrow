import { useId, useRef, useState } from 'react';
import type { SavedTask, TaskInput, TaskSendBack } from '../api.ts';
import { acknowledgeTaskSteps, taskDraft, taskInput, type TaskPerson, type TaskOccurrence } from '../tasks-client.ts';
import { TASK_PICTURE_KEYS, taskPicture, taskPictureToStore } from '../../../shared/tasks-pictures.ts';
import { kitPicture } from '../wall/kit/kit.ts';
import { TaskPersonMark, TaskPictureMark } from './TaskMarks.tsx';
import { TaskRepeat } from './TaskRepeat.tsx';
import { TaskTodayControls } from './TaskTodayControls.tsx';

/** A kit picture in words: the part of its label before the colon ("Make the bed"). */
function pictureWords(key:string):string{return kitPicture('task',key)?.label.split(':')[0]??key;}
/** `wall`: drawn at the kitchen wall, whose typeface has no emoji: each person in Who is their mark and name, never a glyph. */
export function TaskEditor({person,people,saved,readAloud,busy,onSave,onBack,onArchive,todayItems=[],onMark,onSendBack,wall=false}:{person:TaskPerson;people:TaskPerson[];saved?:SavedTask;readAloud:boolean;busy:boolean;onSave:(input:TaskInput,read:boolean,onSaved?:(saved:SavedTask)=>void)=>Promise<void>;onBack:()=>void;onArchive?:()=>void;todayItems?:TaskOccurrence[];onMark?:(item:TaskOccurrence)=>void;onSendBack?:(input:TaskSendBack)=>void;wall?:boolean}) {
  const [draft,setDraft]=useState(()=>{const initial=taskDraft(person.id,saved);if(saved&&initial.picture)initial.picture=taskPictureToStore(initial.picture,initial.name);return initial;}),[read,setRead]=useState(readAloud),[error,setError]=useState('');
  const nextStep=useRef(0);
  const nameId=useId(),update=<K extends keyof typeof draft>(key:K,value:typeof draft[K])=>setDraft(current=>({...current,[key]:value}));
  return <form className="tasks-phone" onSubmit={async e=>{e.preventDefault();setError('');const submitted=draft.steps;try{await onSave(taskInput(draft),read,saved=>setDraft(current=>acknowledgeTaskSteps(current,submitted,saved)));}catch(error){setError(error instanceof Error?error.message:'No se pudo guardar la tarea.');}}}>
    <header className="tasks-bar">{/* The desk keeps the editor's page title; on the phone it is the form's section label (C-15). One is visible at each width. */}<h1 className="page-title desk-only">{saved?'Cambiar tarea':'Agregar una tarea'}</h1><h2 className="label touch-only">{saved?'Cambiar tarea':'Agregar una tarea'}</h2><button type="button" className="btn btn-quiet" onClick={onBack} disabled={busy}>‹ Volver</button></header>
    <p className="tasks-sub">Para {person.name} · decilo como lo dirías en voz alta</p>
    <div className="card tasks-form">
      {saved&&onMark&&onSendBack?<TaskTodayControls items={todayItems} name={person.name} busy={busy} onMark={onMark} onSendBack={onSendBack}/>:null}
      <label className="tasks-field label" htmlFor={nameId}>Qué<input id={nameId} autoFocus required maxLength={120} value={draft.name} onChange={e=>update('name',e.currentTarget.value)}/></label>
      {/* The painted set only (wall beats ISC-71, ISC-120): no typed glyph, which the kitchen wall could not draw. Until a
          parent picks one, the picture is the keyword pick of the name, shown pressed as she types. */}
      <fieldset className="tasks-field"><legend className="label">Dibujo <span className="tasks-picture-chosen">{pictureWords(taskPicture(draft.picture,draft.name))}{draft.picture?'':' · elegido según el nombre'}</span></legend><div className="tasks-chips tasks-pictures">{TASK_PICTURE_KEYS.map(key=><button type="button" key={key} className="btn btn-quiet tasks-picture-pick" aria-label={pictureWords(key)} aria-pressed={taskPicture(draft.picture,draft.name)===key} onClick={()=>update('picture',key)}><TaskPictureMark picture={key} name="" size={48}/></button>)}</div></fieldset>
      <fieldset className="tasks-field"><legend className="label">Quién</legend><div className={wall?"tasks-chips tasks-who-chips":"tasks-chips tasks-pictures"}>{people.map(p=><button type="button" key={p.id} className="btn btn-quiet" aria-label={p.name} aria-pressed={draft.who.includes(p.id)} onClick={()=>update('who',draft.who.includes(p.id)?draft.who.filter(id=>id!==p.id):[...draft.who,p.id])}>{wall?<><TaskPersonMark id={p.id} name={p.name} size={40}/><span aria-hidden="true">{p.name}</span></>:p.glyph}</button>)}</div>
        <div className="tasks-chips">{(['each','turns'] as const).map(mode=><button type="button" className="btn btn-quiet" key={mode} aria-pressed={draft.mode===mode} onClick={()=>update('mode',mode)}>{mode==='each'?'Cada uno la hace':'Por turnos'}</button>)}</div>
        {draft.mode==='turns'?<><p className="tasks-meta">Orden de turnos: {draft.who.map(id=>people.find(p=>p.id===id)?.name??'Ex integrante').join(' → ')||'Elegí a quién le toca por turnos.'}</p><label className="tasks-field">Primer turno<select value={draft.start_person??''} onChange={e=>update('start_person',e.currentTarget.value||undefined)}><option value="">Mantener el turno actual</option>{draft.who.map(id=><option key={id} value={id}>{people.find(p=>p.id===id)?.name??'Ex integrante'}</option>)}</select></label></>:null}
      </fieldset>
      <TaskRepeat rule={draft.rule} onChange={rule=>setDraft(current=>({...current,rule,habit:rule.freq==='once'?false:current.habit}))}/>
      <fieldset className="tasks-field"><legend className="label">En qué momento del día</legend><div className="tasks-chips">{[[1,'Mañana'],[2,'Tarde'],[4,'Noche'],[0,'Cualquier hora']].map(([bit,label])=><button key={bit} type="button" className="btn btn-quiet" aria-pressed={bit===0?draft.parts===0:!!(draft.parts&Number(bit))} onClick={()=>update('parts',bit===0?0:draft.parts^Number(bit))}>{label}</button>)}</div></fieldset>
      <fieldset className="tasks-field"><legend className="label">Pasos (opcional)</legend>{draft.steps.map((step,i)=><div className="tasks-inline" key={step.id}><label className="tasks-field">Paso {i+1}<input maxLength={120} value={step.name} onChange={e=>{const name=e.currentTarget.value;update('steps',draft.steps.map(s=>s.id===step.id?{...s,name}:s));}}/></label><button type="button" className="btn btn-quiet" aria-label={`Quitar el paso ${i+1}`} onClick={()=>update('steps',draft.steps.filter(s=>s.id!==step.id))}>×</button></div>)}<button type="button" className="btn btn-quiet" disabled={draft.steps.length>=30} onClick={()=>{const id=`${nameId}-step-${nextStep.current++}`;update('steps',[...draft.steps,{id,name:'',persisted:false}]);}}>+ Agregar un paso</button></fieldset>
      <label className="tasks-toggle"><span>Contar una racha<small>{draft.rule.freq==='once'?'Para tareas que se repiten':'Esto la vuelve un hábito'}</small></span><input type="checkbox" disabled={draft.rule.freq==='once'} checked={draft.habit} onChange={e=>update('habit',e.currentTarget.checked)}/></label>
      <label className="tasks-toggle"><span>Leerla en voz alta<small>Para toda la lista de {person.name}</small></span><input type="checkbox" checked={read} onChange={e=>setRead(e.currentTarget.checked)}/></label>
    </div>
    {error?<p role="alert" className="tasks-message">{error}</p>:null}
    <button className="btn tasks-main" type="submit" disabled={busy}>{busy?'Guardando…':'Guardar'}</button>
    {saved&&onArchive?<button type="button" className="btn btn-danger" disabled={busy} onClick={onArchive}>Archivar tarea</button>:null}
  </form>;
}
