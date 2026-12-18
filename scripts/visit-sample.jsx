import { useState } from "react";
import { createRoot } from "react-dom/client";
import { VERSION } from "../src/lib/version";
import "../src/app/globals.css";
import "../src/app/themes.css";
import { VisitTimeline } from "../src/app/bookings/VisitTimeline";

const labels = { BOOKED:"Booked", CONFIRMED:"Confirmed", ARRIVING:"Arriving", ARRIVED:"Arrived", DONE:"Sale logged" };
const cases = [
  ["Direct arrival","BOOKED","ARRIVED"], ["On the way","ARRIVING","ARRIVED"],
  ["Confirmed visit","CONFIRMED","ARRIVED"], ["Arriving","BOOKED","ARRIVING"],
  ["Sale linked",null,"DONE"], ["Another staff update","BOOKED","ARRIVED"],
  ["Missing history",null,"ARRIVED"], ["Restricted role",null,"ARRIVED"],
];
function Sample({ index }) {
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
  const [index,choose] = useState(0);
  const [reset,restart] = useState(0);
  return <main style={{maxWidth:510,margin:"auto",padding:16}}>
    <strong>Hermosa OS v{VERSION} · {BUILD_SHA}</strong>
    <h1>Bookings</h1><p>Sample data only. Tap the gold step to review the visit.</p>
    <div style={{display:"flex",gap:8}}>
      <select aria-label="Sample visit" value={index} style={{minWidth:0,flex:1}} onChange={e=>choose(Number(e.target.value))}>
        {cases.map(([label],i)=><option key={label} value={i}>{label}</option>)}
      </select><button onClick={()=>restart(reset+1)}>Reset</button>
    </div>
    <Sample key={index+"-"+reset} index={index}/>
  </main>;
}
createRoot(document.getElementById("sample")).render(<Preview/>);
