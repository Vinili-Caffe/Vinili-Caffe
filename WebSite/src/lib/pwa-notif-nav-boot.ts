/**
 * Boot async (head): se lo SW ha stashato una URL da notificationclick,
 * vai lì PRIMA del resume PWA (altrimenti iOS resta su start_url/home).
 * Marker: pushClickNavIos7 — ritenta lo stash (race: pagina parte prima del put SW), solo su iOS (resumeFast1).
 */
export const PWA_NOTIF_NAV_BOOT = `(async function(){try{
if(window.__vcNotifNavBoot)return;window.__vcNotifNavBoot=1;
function markReady(){try{window.__vcNotifNavReady=1}catch(eR){}}
if(!("caches" in window)){markReady();return}
var CACHE="vc-notif-pending-v1";
var REQ="/__vc_notif_pending";
function pathKey(href){
  try{
    var u=new URL(String(href||""),location.origin);
    if(u.origin!==location.origin)return"";
    var p=String(u.pathname||"/");
    if(p!=="/"&&p.charAt(p.length-1)!=="/")p+="/";
    return p+String(u.search||"")+String(u.hash||"");
  }catch(e){return""}
}
function go(next){
  try{
    sessionStorage.setItem("vc-pwa-left-start","1");
    sessionStorage.removeItem("vc-pwa-want-home");
    sessionStorage.setItem("vc-notif-pending-nav",next);
    sessionStorage.setItem("vc-notif-pending-nav-at",String(Date.now()));
    window.__vcNotifNavDone=1;
    window.__vcPwaResumeSkip=1;
  }catch(eT){}
  markReady();
  try{location.replace(next)}catch(eR){try{location.href=next}catch(e2){}}
}
async function readStash(){
  try{
    var cache=await caches.open(CACHE);
    var res=await cache.match(REQ);
    if(!res)return null;
    var data=null;
    try{data=await res.json()}catch(eJ){data=null}
    var url=String(data&&data.url||"").trim();
    var at=Number(data&&data.t||0)||0;
    if(!url||(at>0&&Date.now()-at>180000)){
      await cache.delete(REQ).catch(function(){});
      return null;
    }
    var u=null;
    try{u=new URL(url,location.origin)}catch(eU){return null}
    if(u.origin!==location.origin)return null;
    var next=pathKey(u.href);
    return next||null;
  }catch(e){return null}
}
try{
/* iOS: tap push → start_url mentre lo SW ancora scrive lo stash; ritenta qualche volta.
   Altrove (Android, computer) lo SW apre direttamente la pagina giusta: una lettura basta.
   Prima i tentativi valevano per tutti: l'app installata restava ~1,6 s sulla home e poi saltava all'ultima pagina. */
var ua=String(navigator.userAgent||"");
var ios=/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&(navigator.maxTouchPoints||0)>1);
var delays=ios?[0,80,200,450,900,1600]:[0];
for(var i=0;i<delays.length;i++){
  if(delays[i]>0)await new Promise(function(r){setTimeout(r,delays[i]- (i?delays[i-1]:0))});
  var next=await readStash();
  if(!next)continue;
  var here=pathKey(location.href);
  if(next===here){
    try{var c=await caches.open(CACHE);await c.delete(REQ)}catch(eD){}
    try{sessionStorage.setItem("vc-pwa-left-start","1");sessionStorage.removeItem("vc-pwa-want-home");sessionStorage.removeItem("vc-notif-pending-nav")}catch(eS){}
    window.__vcNotifNavDone=1;
    markReady();
    return;
  }
  go(next);
  return;
}
markReady();
}catch(eInner){markReady()}
}catch(eAll){try{window.__vcNotifNavReady=1}catch(eZ){}}})();`;
