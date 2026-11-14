// Leaflet dark/neon tactical map, driven by window.update(data) / window.command(cmd).
export type MapMarker = { id: string; name: string; lat: number; lng: number; color: string; sub: string; online: boolean };
export type MapData = {
  me: { lat: number; lng: number; accuracy: number; name: string } | null;
  team: MapMarker[];
  heat: { lat: number; lng: number; rsrp: number | null }[];
  showHeat: boolean;
  cone: [number, number][] | null;
  tower: { lat: number; lng: number; color: string; label: string } | null;
};
export type MapCommand = { type: "center" | "fit"; n: number } | null;

export const MAP_HTML = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>
html,body,#map{margin:0;padding:0;height:100%;width:100%;background:#050505}
.leaflet-container{background:#050505;font-family:sans-serif}
.av{position:absolute;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:15px;border:2px solid;background:#111318;display:flex;align-items:center;justify-content:center;color:#F5F7FA;font:700 12px sans-serif;box-shadow:0 0 10px currentColor}
.av.off{opacity:.45}
.tag{position:absolute;transform:translate(-50%,20px);white-space:nowrap;background:rgba(5,5,5,.85);border:1px solid #2C3240;color:#F5F7FA;font:600 10px sans-serif;padding:2px 6px;border-radius:4px}
.me{position:absolute;transform:translate(-50%,-50%);width:18px;height:18px;border-radius:9px;background:#39FF14;border:3px solid #050505;box-shadow:0 0 0 2px #39FF14,0 0 18px #39FF14}
.pulse{position:absolute;transform:translate(-50%,-50%);width:46px;height:46px;border-radius:23px;border:2px solid #39FF14;animation:p 1.8s ease-out infinite}
@keyframes p{0%{opacity:.9;transform:translate(-50%,-50%) scale(.4)}100%{opacity:0;transform:translate(-50%,-50%) scale(1.4)}}
.bts{position:absolute;transform:translate(-50%,-50%);width:22px;height:22px;border-radius:4px;border:2px solid;background:#050505;display:flex;align-items:center;justify-content:center;font:700 11px sans-serif}
</style></head><body><div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var map=L.map('map',{zoomControl:false,attributionControl:false}).setView([-6.1754,106.8272],15);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,maxNativeZoom:16}).addTo(map);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,maxNativeZoom:16}).addTo(map);
var heatL=L.layerGroup().addTo(map),sectorL=L.layerGroup().addTo(map),teamL=L.layerGroup().addTo(map),meL=L.layerGroup().addTo(map);
var last=null,centered=false;
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function rc(v){if(v==null)return'#64748B';if(v>=-85)return'#39FF14';if(v>=-95)return'#B6FF00';if(v>=-105)return'#FFC400';if(v>=-115)return'#FF7A00';return'#E1142B'}
function div(html){return L.divIcon({className:'',iconSize:[0,0],html:html})}
window.update=function(d){
  last=d;heatL.clearLayers();sectorL.clearLayers();teamL.clearLayers();meL.clearLayers();
  if(d.showHeat){d.heat.forEach(function(h){L.circleMarker([h.lat,h.lng],{radius:7,stroke:false,fillColor:rc(h.rsrp),fillOpacity:.35}).addTo(heatL)})}
  if(d.cone){L.polygon(d.cone,{color:'#39FF14',weight:1.5,fillColor:'#39FF14',fillOpacity:.14,dashArray:'4 4'}).addTo(sectorL)}
  if(d.tower){
    L.circle([d.tower.lat,d.tower.lng],{radius:40,color:d.tower.color,weight:1,fillOpacity:.2}).addTo(sectorL);
    L.marker([d.tower.lat,d.tower.lng],{icon:div('<div class="bts" style="border-color:'+d.tower.color+';color:'+d.tower.color+'">&#9650;</div><div class="tag">'+esc(d.tower.label)+'</div>')}).addTo(sectorL);
    if(d.me){L.polyline([[d.me.lat,d.me.lng],[d.tower.lat,d.tower.lng]],{color:'#39FF14',weight:3,opacity:.95,dashArray:'10 8'}).addTo(sectorL)}
  }
  d.team.forEach(function(m){
    L.marker([m.lat,m.lng],{icon:div('<div class="av'+(m.online?'':' off')+'" style="border-color:'+m.color+';color:'+m.color+'"><span style="color:#F5F7FA">'+esc(m.name.slice(0,2).toUpperCase())+'</span></div><div class="tag">'+esc(m.name)+' · '+esc(m.sub)+'</div>')}).addTo(teamL)
  });
  if(d.me){
    L.circle([d.me.lat,d.me.lng],{radius:Math.min(d.me.accuracy||10,200),color:'#00E5FF',weight:1,fillOpacity:.06}).addTo(meL);
    L.marker([d.me.lat,d.me.lng],{icon:div('<div class="pulse"></div><div class="me"></div>'),zIndexOffset:1000}).addTo(meL);
    if(!centered){centered=true;map.setView([d.me.lat,d.me.lng],16)}
  }
};
window.command=function(c){
  if(!last)return;
  if(c.type==='center'&&last.me){map.setView([last.me.lat,last.me.lng],17)}
  if(c.type==='fit'&&last.tower){var pts=[[last.tower.lat,last.tower.lng]];if(last.me)pts.push([last.me.lat,last.me.lng]);if(last.cone)pts=pts.concat(last.cone);map.fitBounds(pts,{padding:[40,40]})}
};
</script></body></html>`;
