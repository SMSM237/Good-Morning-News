export function koreaDate(now=Date.now()){return new Date(now+9*3600_000).toISOString().slice(0,10);}
export function scheduleWindow(mode,now=Date.now(),{manual=false,minutes=10}={}){
 if(!Number.isFinite(now)||!Number.isFinite(minutes)||minutes<=0||minutes>45)throw Error('INVALID_WINDOW');
 const date=koreaDate(now),at=time=>Date.parse(`${date}T${time}:00+09:00`);
 if(manual)return {date,canCollect:true,heavyDeadline:now+minutes*60_000,publishDeadline:now+(minutes+2)*60_000,manual:true};
 if(mode==='prepare')return {date,canCollect:now>=at('05:50')&&now<at('06:40'),heavyDeadline:Math.min(at('06:40'),now+45*60_000),publishDeadline:at('06:50'),manual:false};
 if(mode==='recover')return {date,canCollect:now>=at('07:15')&&now<at('12:00'),heavyDeadline:Math.min(at('12:00'),now+10*60_000),publishDeadline:Math.min(at('12:00'),now+12*60_000),manual:false};
 throw Error('INVALID_MODE');
}
