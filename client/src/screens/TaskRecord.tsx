import type { TasksRecordPayload, TaskSendBack } from '../api.ts';
import { taskDayLabel, type TaskPerson } from '../tasks-client.ts';
import { TaskPictureMark } from './TaskMarks.tsx';
type RecordTask=TasksRecordPayload['tasks'][number];
type Cell=RecordTask['cells'][number];
/**
 * Each day's state as a mark of its own shape, beside its word in the key and in every cell's name: a drawn tick
 * (done), a cross, the letter P, a back arrow and a dot. Drawn the same on the phone and at the kitchen wall,
 * whose one typeface (P052) has no tick and no return arrow, so neither is ever a character here.
 */
const SYMBOL:Record<Cell['state'],string>={done:'',not_done:'×',pardoned:'P',sent_back:'←',not_due:'·'};
const WORDS={done:'hecha',not_done:'no hecha',pardoned:'perdonada',sent_back:'devuelta',not_due:'no corresponde'};
function DayMark({state}:{state:Cell['state']}){return state==='done'?<span className="tasks-tick-mark" aria-hidden="true"/>:<>{SYMBOL[state]}</>;}
export function TaskRecord({record,person,people,busy,onPardon,onSendBack,onBack}:{record:TasksRecordPayload;person:TaskPerson;people:TaskPerson[];busy:boolean;onPardon:(task:string,day:string,undo:boolean)=>void;onSendBack:(input:TaskSendBack)=>void;onBack:()=>void}) {
  const action=(task:RecordTask,cell:Cell)=>{
    if(cell.state==='done'){const part=cell.parts.find(p=>p.done);if(part)onSendBack({task_id:task.id,user_id:record.user_id,day:cell.day,part:part.part});}
    else onPardon(task.id,cell.day,cell.state==='pardoned');
  };
  const actionWords=(task:RecordTask,cell:Cell)=>`${cell.state==='done'?'Devolver':cell.state==='pardoned'?'Deshacer el perdón de':'Recuperar la racha de'} ${task.name} · ${taskDayLabel(cell.day)}`;
  return <section className="tasks-phone">
    <header className="tasks-bar"><h1 className="page-title">{person.name}</h1><button className="btn btn-quiet" onClick={onBack}>‹ Volver</button></header>
    <p className="tasks-sub">Las últimas dos semanas · tocá un día no hecho o devuelto para recuperarlo, un día perdonado para deshacer el perdón, un día hecho para devolverlo.</p>
    <div className="card tasks-record"><div className="tasks-record-scroll" tabIndex={0} role="region" aria-label="Registro de tareas de dos semanas; deslizá hacia los costados para ver todos los días">
      <table><caption className="tasks-sr">Últimas dos semanas de {person.name}</caption><thead><tr><th scope="col">Tarea</th>{record.days.map(day=><th key={day} scope="col">{taskDayLabel(day,true)}</th>)}</tr></thead><tbody>{record.tasks.map(task=><tr key={task.id}>
        <th scope="row"><TaskPictureMark picture={task.picture} name={task.name} size={28}/> {task.name}{task.habit&&task.streak!==null&&task.streak>0?<small>racha de {task.streak} días</small>:null}</th>
        {task.cells.map(cell=><td key={cell.day} data-state={cell.state}>{cell.state==='not_due'?<span className="tasks-record-empty" aria-label="no corresponde">·</span>:<button className={`btn btn-quiet tasks-cell tasks-cell-${cell.state}`} disabled={busy} aria-label={actionWords(task,cell)} title={`${WORDS[cell.state]} · ${actionWords(task,cell)}`} onClick={()=>action(task,cell)}><DayMark state={cell.state}/></button>}</td>)}
      </tr>)}</tbody></table>
    </div><div className="tasks-key">{Object.entries(WORDS).map(([key,word])=><span key={key}><b><DayMark state={key as Cell['state']}/></b> {word}</span>)}</div></div>
    <section className="card tasks-record-notes" aria-label="Notas del registro">{record.tasks.flatMap(task=>task.cells.filter(cell=>cell.state==='pardoned'||cell.state==='sent_back').map(cell=><p key={`${task.id}:${cell.day}`}>
      {task.name} · {taskDayLabel(cell.day,true)} · {cell.state==='pardoned'?`perdonada por ${people.find(p=>p.id===cell.pardon?.by_person)?.name??'un adulto'}`:`devuelta${cell.parts.filter(p=>p.sent_back&&p.note).map(p=>`: ${p.note}`).join('')}`}
    </p>))}<p className="tasks-meta">Un perdón mantiene el registro y recupera la racha. Deshacer quita el perdón. Deslizá el registro hacia los costados para ver todos los días.</p></section>
  </section>;
}
