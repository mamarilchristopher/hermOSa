import { HomeVisit } from "../src/app/me/HomeVisit";
import { visitNames } from "../src/lib/visitNames";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { VERSION } from "../src/lib/version";
import "../src/app/globals.css";
import "../src/app/themes.css";
import { VisitTimeline } from "../src/app/bookings/VisitTimeline";

const labels = { NO_SHOW:"Did not arrive", BOOKED:"Booked", CONFIRMED:"Confirmed", ARRIVING:"Arriving", ARRIVED:"Arrived", DONE:"Sale logged" };
const cases = [
  ["Direct arrival","BOOKED","ARRIVED"], ["On the way","ARRIVING","ARRIVED"],
  ["Confirmed visit","CONFIRMED","ARRIVED"], ["Arriving","BOOKED","ARRIVING"],
  ["Sale linked",null,"DONE"], ["Another staff update","BOOKED","ARRIVED"],
  ["Missing history",null,"ARRIVED"], ["Restricted role",null,"ARRIVED"],
];
function Sample({ index, home }) {
  const [,from,to] = cases[index];
  const [visit,set] = useState({ status:to, prior:from, event:1, history:[] });
  const {status,prior,event,history} = visit;
  const update = (next,undo=false) => set({
    status:next, prior:undo?null:status, event:event+1,
    history:[(undo?"Undo · ":"")+labels[status]+" → "+labels[next]+" · Dani", ...history],
  });
  window.sampleVisit = {
    mark(fd) {
      const next=fd.get("decision");
      update(next);
      return {ok:"Saved", marked:next};
    },
    undo(fd) {
      if(index===5 || fd.get("event")!==String(event) || !prior) {
        if(index===5) update("DONE");
        return {error:"Visit changed. Undo was not applied."};
      }
      update(prior,true);
      return {ok:prior};
    },
  };
  if (home) {
    const at = "2026-12-18T23:12:00Z";
    const row = { id:"sample", branch_id:"sample", client_name:"Mia Santos", services:"Diode Full Legs",
      appointment_time:"10:30", appointment_date:"2026-12-19", booked_on:"2026-12-17", updated_at:String(event),
      status, status_by:"me", status_at:at };
    return <div className="card home-bookings">
      <h2>Bookings today</h2>
      <div className="glance-branch">
        <div className="hb-branch">Sample clinic · 1 booking</div>
        <HomeVisit row={row} canMark={index!==7} canLog={false} bookedBy="Dani" sale={status==="DONE"?"logged":undefined}
          who={visitNames([], {user_id:"me", display_name:"Dani Cruz"})}
          reviews={{sample:{status, updated:String(event), event:String(event), target:prior, reason:index===7?"FORBIDDEN":"NO_UPDATE",
            history:history.map(line=>{const [a,b]=line.replace("Undo · ","").split(" · ")[0].split(" → ");
              return {at,actor:"me",from:a,to:b,undo:line.startsWith("Undo")}})}}} />
      </div>
    </div>;
  }
  return <div className="booking-row visit-card">
    <VisitTimeline client="Mia Santos" id="sample" status={status} label={labels[status]} sold={status==="DONE"}
      bookingDate="Dec 19" bookedBy="Dani" canMark={index!==7} deposit="₱300"
      update={{actor:"Dani",day:"Sat, Dec 19, 2026",time:"7:12 AM"}}
      title={<strong>Mia Santos</strong>} service={<p>Diode Full Legs · ₱1,500 · DP ₱300</p>}
      undo={prior && status!=="DONE" ? {event:String(event),updated:String(event),branch:"sample",date:"2026-12-19",target:labels[prior]} : undefined}
      blocked={index===7?"FORBIDDEN":index===6?"UNKNOWN":"NO_UPDATE"} history={history}>
      {["ARRIVED","ARRIVING"].includes(status) && <p>Sales are unavailable in this sample.</p>}
    </VisitTimeline>
  </div>;
}
function Preview() {
  const [home,setHome] = useState(false);
  const [index,choose] = useState(0);
  const [reset,restart] = useState(0);
  return <main style={{maxWidth:510,margin:"auto",padding:16}}>
    <strong>Hermosa OS v{VERSION} · {BUILD_SHA}</strong>
    <h1>{home?"Home":"Bookings"}</h1><button onClick={()=>setHome(!home)}>{home?"Show Bookings":"Show Home"}</button><p>Sample data only. Tap the gold step to review the visit.</p>
    <div style={{display:"flex",gap:8}}>
      <select aria-label="Sample visit" value={index} style={{minWidth:0,flex:1}} onChange={e=>choose(Number(e.target.value))}>
        {cases.map(([label],i)=><option key={label} value={i}>{label}</option>)}
      </select><button onClick={()=>restart(reset+1)}>Reset</button>
    </div>
    <Sample home={home} key={index+"-"+reset+home} index={index}/>
  </main>;
}
createRoot(document.getElementById("sample")).render(<Preview/>);
