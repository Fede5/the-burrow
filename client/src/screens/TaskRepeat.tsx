import { ruleWords, type TaskRule } from '../../../shared/tasks-words.ts';
const DAYS=['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
export function TaskRepeat({rule,onChange}:{rule:TaskRule;onChange:(rule:TaskRule)=>void}) {
  const choose=(kind:string)=>{
    const interval=rule.freq==='once'?1:rule.interval,until=rule.freq==='once'?undefined:rule.until;
    onChange(kind==='once'?{freq:'once'}:kind==='weekdays'?{freq:'weekly',interval:1,weekdays:[1,2,3,4,5],until}:kind==='weekly'?{freq:'weekly',interval,weekdays:[1],until}:kind==='monthly'?{freq:'monthly',interval,monthday:1,until}:{freq:'daily',interval:1,until});
  };
  return <fieldset className="tasks-field"><legend className="label">Con qué frecuencia</legend>
    <div className="tasks-chips">{[['daily','Todos los días'],['weekdays','Días de semana'],['weekly','Elegir días'],['monthly','Todos los meses'],['once','Una vez']].map(([kind,label])=><button key={kind} type="button" className="btn btn-quiet" aria-pressed={kind==='weekdays'?rule.freq==='weekly'&&rule.interval===1&&rule.weekdays.join(',')==='1,2,3,4,5':kind===rule.freq} onClick={()=>choose(kind)}>{label}</button>)}</div>
    {rule.freq!=='once'?<label className="tasks-inline">Cada <input type="number" min="1" max="365" value={rule.interval} onChange={e=>onChange({...rule,interval:Number(e.currentTarget.value)})}/>{rule.freq==='daily'?'día(s)':rule.freq==='weekly'?'semana(s)':'mes(es)'}</label>:<label className="tasks-field">Fecha (opcional)<input type="date" value={rule.date??''} onChange={e=>onChange({freq:'once',...(e.currentTarget.value?{date:e.currentTarget.value}:{})})}/><span className="tasks-meta">Sin fecha, queda hasta que se haga.</span></label>}
    {rule.freq==='weekly'?<div className="tasks-chips">{DAYS.map((day,index)=><button key={day} type="button" className="btn btn-quiet" aria-label={day} aria-pressed={rule.weekdays.includes(index)} onClick={()=>onChange({...rule,weekdays:rule.weekdays.includes(index)?rule.weekdays.filter(d=>d!==index):[...rule.weekdays,index].sort()})}>{day.slice(0,3)}</button>)}</div>:null}
    {rule.freq==='monthly'?<>
      <label className="tasks-field">El <select value={'monthday' in rule?'date':'weekday'} onChange={e=>onChange(e.currentTarget.value==='date'?{freq:'monthly',interval:rule.interval,monthday:1,until:rule.until}:{freq:'monthly',interval:rule.interval,ordinal:1,weekday:6,until:rule.until})}><option value="date">Un día del mes</option><option value="weekday">Un día de la semana del mes</option></select></label>
      {'monthday' in rule?<label className="tasks-inline">Día <input type="number" min="1" max="31" value={rule.monthday} onChange={e=>onChange({...rule,monthday:Number(e.currentTarget.value)})}/><span className="tasks-meta">En un mes más corto usa el último día.</span></label>:<div className="tasks-inline"><label>Cuál <select value={rule.ordinal} onChange={e=>onChange({...rule,ordinal:Number(e.currentTarget.value)})}>{[[1,'Primero'],[2,'Segundo'],[3,'Tercero'],[4,'Cuarto'],[5,'Quinto'],[-1,'Último']].map(([n,label])=><option key={n} value={n}>{label}</option>)}</select></label><label>Día de la semana <select value={rule.weekday} onChange={e=>onChange({...rule,weekday:Number(e.currentTarget.value)})}>{DAYS.map((d,i)=><option key={d} value={i}>{d}</option>)}</select></label></div>}
    </>:null}
    {rule.freq!=='once'?<label className="tasks-field">Fecha de fin (opcional)<input type="date" value={rule.until??''} onChange={e=>{const {until:_,...rest}=rule;onChange(e.currentTarget.value?{...rest,until:e.currentTarget.value}:rest);}}/></label>:null}
    <p className="tasks-meta" aria-live="polite">{ruleWords(rule)}</p>
  </fieldset>;
}
