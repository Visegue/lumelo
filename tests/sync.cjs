const assert=require('node:assert/strict');

// Sorterade tider i sekunder. Referensernas mätfönster får inte överlappa.
function measure(expected,hits,windowMs){
 const errors=[];
 let i=0;
 for(const [index,time] of expected.entries()){
   if(index)assert.ok((time-expected[index-1])*1000>2*windowMs);
   while(i<hits.length && (hits[i]-time)*1000 < -windowMs)i++;
   let best=Infinity;
   while(i<hits.length && (hits[i]-time)*1000<=windowMs){
     best=Math.min(best,Math.abs(hits[i++]-time)*1000);
   }
   if(Number.isFinite(best))errors.push(best);
 }
 errors.sort((a,b)=>a-b);
 const n=errors.length;
 return {
   missed:expected.length-n,extra:hits.length-n,
   medianMs:n?(errors[Math.floor((n-1)/2)]+errors[Math.floor(n/2)])/2:null,
   maxMs:errors.at(-1)??null
 };
}

function checkSync(t,label,expected,hits,windowMs){
 const result=measure(expected,hits,windowMs);
 t.diagnostic(label+' '+JSON.stringify(result));
 assert.equal(result.missed,0);
 assert.equal(result.extra,0);
 return result;
}
module.exports={measure,checkSync};
