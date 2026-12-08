'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { geoOrthographic, geoMercator, geoPath, geoGraticule, geoGraticule10, geoDistance, type GeoProjection } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';
import { Artwork } from './Artwork';
import { cities, emotions, type Letter } from '../lib/data';
import { shownFeelings } from '../lib/feelings';

const CX = 300, CY = 285, R = 242;                 // the globe in the SVG
const FRAME = { x: 34, y: 58, w: 532, h: 454 };    // the flat map a searched place opens into
const SPREAD = 60;                                 // min distance between letters on the flat map (a letter there is 45 × 31)
const PAD_LNG = 7, PAD_LAT = 4.5;                  // degrees of land shown around the outermost city (the land outline is low-detail, so not closer)
const clampLat = (v: number) => Math.max(-70, Math.min(70, v));
const ease = (t: number) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
type City = (typeof cities)[number];
type Placed = { l: Letter; c: City; ax: number; ay: number; x: number; y: number };

/** Push letters apart until none overlap, keeping them inside the map frame. Deterministic, so letters don't jump between renders. */
function spread(points: Placed[]) {
  const minX = FRAME.x + 28, maxX = FRAME.x + FRAME.w - 28, minY = FRAME.y + 28, maxY = FRAME.y + FRAME.h - 18;
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
      const a = points[i], b = points[j];
      let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy);
      if (d >= SPREAD) continue;
      if (d < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); }
      const push = (SPREAD - d) / 2 / (d || 1);
      a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push; moved = true;
    }
    for (const p of points) { p.x = Math.max(minX, Math.min(maxX, p.x)); p.y = Math.max(minY, Math.min(maxY, p.y)); }
    if (!moved) break;
  }
  return points;
}

/** The letter envelope drawn on the globe and on the map. */
function Envelope({ l, c, x, y, i, focusId, faded, big, onSelect }: { l: Letter; c: City; x: number; y: number; i: number; focusId?: string; faded?: boolean; big?: boolean; onSelect: (l: Letter) => void }) {
  return <g transform={`translate(${x},${y})${big ? " scale(1.25)" : ""}`} role="button" tabIndex={0} aria-label={`Read ${l.createdAt ? 'a letter' : 'an example letter'} from ${c.name}`} onClick={() => onSelect(l)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(l) } }} className="globe-letter" opacity={faded ? .45 : 1}>
    <title>{c.name} · {shownFeelings(l).map(f => emotions.find(e => e.id === f)?.label).join(', ')}</title>
    <g className="floating-letter" style={{ animationDelay: `-${i * .6}s` }}><ellipse cx="0" cy="12" rx="13" ry="3" fill="#384b30" opacity=".13" /><rect x="-18" y="-17" width="36" height="25" rx="2" fill="#fffaf0" stroke="#a96154" strokeWidth="1.1" /><path d="M-18-16L0-2L18-16M-17 7L-6-3M17 7L6-3" stroke="#b67b6c" fill="none" strokeWidth=".8" />{shownFeelings(l).map((f, i, all) => <circle key={f} cx={(i - (all.length - 1) / 2) * 7} cy="-2" r={all.length > 1 ? 2.6 : 3} fill={emotions.find(e => e.id === f)?.color} />)}{l.id === focusId && <circle cy="-4" r="28" className="new-letter-ring" fill="none" stroke="#ae6254" strokeDasharray="3 5" />}</g>
  </g>;
}

export default function Globe({letters,onSelect,focusId,center,focusCities}:{letters:Letter[];onSelect:(letter:Letter)=>void;focusId?:string;center?:[number,number];focusCities?:string[]}){
  const [land,setLand]=useState<GeoPermissibleObjects|null>(null);
  const [angle,setAngle]=useState<[number,number]>([-12,-18]);
  const [mapT,setMapT]=useState(0);                        // 0 = globe, 1 = flat map fully open
  const [pan,setPan]=useState<[number,number]>([0,0]);     // dragging the flat map
  const [mapError,setMapError]=useState(false);
  const drag=useRef<{x:number;y:number;angle:[number,number];pan:[number,number]}|null>(null);
  const anim=useRef(0);
  const angleNow=useRef(angle);
  useEffect(()=>{angleNow.current=angle},[angle]);
  const flat=mapT>0;

  function run(ms:number,frame:(e:number)=>void,done?:()=>void){
    cancelAnimationFrame(anim.current);
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){frame(1);done?.();return}
    const start=performance.now();
    const step=(now:number)=>{const t=Math.min(1,(now-start)/ms);frame(ease(t));if(t<1)anim.current=requestAnimationFrame(step);else done?.()};
    anim.current=requestAnimationFrame(step);
  }
  useEffect(()=>()=>cancelAnimationFrame(anim.current),[]);

  useEffect(()=>{const ac=new AbortController();fetch('/data/land.json',{signal:ac.signal}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>setLand(data as GeoPermissibleObjects)).catch(e=>{if(e.name!=='AbortError')setMapError(true)});return()=>ac.abort()},[]);
  useEffect(()=>{if(center)return;const letter=letters.find(l=>l.id===focusId);const city=cities.find(c=>c.id===letter?.cityId);if(city)setAngle([-city.lng,-city.lat]);},[focusId,letters]);// eslint-disable-line react-hooks/exhaustive-deps

  // A searched place: turn the globe to it, then unfold it into a flat map. The whole world: fold the map back into the globe.
  const focusKey=focusCities?.join(',');
  useEffect(()=>{
    if(!center){run(450,e=>setMapT(t=>Math.min(t,1-e)));return}
    const from=angleNow.current,to:[number,number]=[-center[0],clampLat(-center[1])];
    const dLng=((to[0]-from[0])%360+540)%360-180;   // turn the short way round
    setMapT(0);setPan([0,0]);
    run(750,e=>setAngle([from[0]+dLng*e,from[1]+(to[1]-from[1])*e]),()=>run(650,setMapT));
  },[center?.[0],center?.[1],focusKey]);// eslint-disable-line react-hooks/exhaustive-deps

  const globe=useMemo(()=>geoOrthographic().scale(R).translate([CX,CY]).rotate([angle[0],angle[1]]).clipAngle(90).precision(.4),[angle]);
  const globePath=useMemo(()=>geoPath(globe),[globe]);

  // The flat map: Mercator around the place, fitted so all its cities (plus a little land around them) fill the frame.
  const fitted=useMemo(()=>{
    if(!center||!focusCities)return null;
    const pts=cities.filter(c=>focusCities.includes(c.id)).flatMap(c=>[[c.lng-PAD_LNG,c.lat-PAD_LAT],[c.lng+PAD_LNG,c.lat+PAD_LAT]] as [number,number][]);
    if(!pts.length)return null;
    const p=geoMercator().rotate([-center[0],0]).fitExtent([[FRAME.x+40,FRAME.y+40],[FRAME.x+FRAME.w-40,FRAME.y+FRAME.h-40]],{type:'MultiPoint',coordinates:pts});
    return {scale:p.scale(),translate:p.translate() as [number,number],rotate:-center[0]};
  },[center?.[0],center?.[1],focusKey]);// eslint-disable-line react-hooks/exhaustive-deps
  const map=useMemo<GeoProjection|null>(()=>{
    if(!fitted)return null;
    // Unfolding: the map grows from about the globe's size into the fitted view, around the frame's centre.
    const k=.35+.65*mapT, fx=FRAME.x+FRAME.w/2, fy=FRAME.y+FRAME.h/2;
    return geoMercator().rotate([fitted.rotate,0]).scale(fitted.scale*k)
      .translate([fx+(fitted.translate[0]-fx)*k+pan[0],fy+(fitted.translate[1]-fy)*k+pan[1]]);
  },[fitted,mapT,pan]);
  const mapPath=useMemo(()=>map&&geoPath(map),[map]);
  const grid=useMemo(()=>{if(!fitted)return geoGraticule10();const s=fitted.scale>2500?1:fitted.scale>900?2:fitted.scale>350?5:10;return geoGraticule().step([s,s])()},[fitted]);
  const inPlace=(l:Letter)=>!focusCities||focusCities.includes(l.cityId);

  // Globe: letters of one city stack in a small grid.
  const onGlobe=useMemo(()=>{const out:Placed[]=[];for(const l of letters){const c=cities.find(c=>c.id===l.cityId);if(!c||geoDistance([c.lng,c.lat],[-angle[0],-angle[1]])>=1.48)continue;
    const p=globe([c.lng,c.lat])!;const k=letters.filter(x=>x.cityId===l.cityId).findIndex(x=>x.id===l.id);out.push({l,c,ax:p[0],ay:p[1],x:p[0]+(k%3)*17-8,y:p[1]-Math.floor(k/3)*19})}return out},[letters,globe,angle]);
  // Flat map: letters fan out around their city and are pushed apart so each one can be clicked.
  const onMap=useMemo(()=>{if(!map)return [];const out:Placed[]=[];for(const l of letters){const c=cities.find(c=>c.id===l.cityId);if(!c)continue;const p=map([c.lng,c.lat]);
    if(!p||p[0]<FRAME.x+6||p[0]>FRAME.x+FRAME.w-6||p[1]<FRAME.y+6||p[1]>FRAME.y+FRAME.h-6)continue;
    const k=letters.filter(x=>x.cityId===l.cityId).findIndex(x=>x.id===l.id),r=k?30*Math.sqrt(k):0,a=k*2.4;out.push({l,c,ax:p[0],ay:p[1],x:p[0]+r*Math.cos(a),y:p[1]+r*Math.sin(a)})}
    return spread(out)},[letters,map]);
  // One pin per city on the map. Label the searched place's cities first, and skip a label that would sit on another.
  const pins=[...new Map(onMap.map(p=>[p.c.id,p])).values()].sort((a,b)=>Number(inPlace(b.l))-Number(inPlace(a.l)))
    .reduce<(Placed&{label:boolean})[]>((done,p)=>[...done,{...p,label:!done.some(q=>q.label&&Math.abs(q.ax-p.ax)<60&&Math.abs(q.ay-p.ay)<16)}],[]);

  return <div className="globe-container">
    <svg className="globe-svg" viewBox="0 0 600 580" role="img" tabIndex={0} aria-label={flat?'Flat map of the searched place with its letters. Drag to move the map, or use the arrow keys.':'Interactive world globe with letters placed by city. Drag to rotate, or use the arrow keys.'}
      onKeyDown={e=>{const k:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]};const m=k[e.key];if(!m)return;e.preventDefault();
        if(flat)setPan(p=>[p[0]-m[0]*40,p[1]+m[1]*40]);else{cancelAnimationFrame(anim.current);setAngle(a=>[a[0]+m[0]*20,clampLat(a[1]+m[1]*12)])}}}
      onPointerDown={e=>{if((e.target as Element).closest('[role="button"]'))return;if(!flat)cancelAnimationFrame(anim.current);drag.current={x:e.clientX,y:e.clientY,angle,pan};e.currentTarget.setPointerCapture(e.pointerId)}}
      onPointerMove={e=>{if(!drag.current)return;const r=e.currentTarget.getBoundingClientRect(),u=600/r.width,dx=e.clientX-drag.current.x,dy=e.clientY-drag.current.y;
        if(flat)setPan([drag.current.pan[0]+dx*u,drag.current.pan[1]+dy*u]);else setAngle([drag.current.angle[0]+dx*.45,clampLat(drag.current.angle[1]-dy*.35)])}}
      onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{drag.current=null}}>
      <defs><radialGradient id="ocean" cx="38%" cy="30%"><stop offset="0" stopColor="#f5f2e8"/><stop offset="1" stopColor="#e9e8db"/></radialGradient><filter id="map-pencil"><feTurbulence baseFrequency=".04" numOctaves="3" seed="6" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.6"/></filter>
        <clipPath id="flat-map-frame"><rect x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} rx="10"/></clipPath></defs>

      {/* The globe. It fades away as the flat map unfolds. */}
      <g opacity={1-mapT} style={{pointerEvents:flat?'none':undefined}} aria-hidden={flat||undefined}>
        <ellipse cx="300" cy="553" rx="165" ry="9" fill="#4e5845" opacity=".045"/>
        <circle cx="300" cy="285" r="248" stroke="#a2a58a" strokeWidth=".75" strokeDasharray="2 6" fill="none"/>
        <path d={globePath({type:'Sphere'})||''} fill="url(#ocean)" stroke="#8f987f" strokeWidth="1.3"/>
        <path d={globePath(geoGraticule10())||''} fill="none" stroke="#a8ad95" strokeWidth=".6" opacity=".5"/>
        {land&&<path d={globePath(land)||''} fill="#a3af8e" stroke="#798a68" strokeWidth=".8" filter="url(#map-pencil)"/>}
        {onGlobe.map((p,i)=><Envelope key={p.l.id} {...p} i={i} focusId={focusId} onSelect={onSelect}/>)}
      </g>

      {/* The flat map of a searched place. */}
      {map&&mapPath&&flat&&<g opacity={mapT}>
        <rect x={FRAME.x-7} y={FRAME.y-7} width={FRAME.w+14} height={FRAME.h+14} rx="15" fill="none" stroke="#a2a58a" strokeWidth=".75" strokeDasharray="2 6"/>
        <rect x={FRAME.x} y={FRAME.y+FRAME.h+12} width={FRAME.w} height="8" rx="4" fill="#4e5845" opacity=".045"/>
        <g clipPath="url(#flat-map-frame)">
          <rect x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} fill="url(#ocean)"/>
          <path d={mapPath(grid)||''} fill="none" stroke="#a8ad95" strokeWidth=".6" opacity=".5"/>
          {land&&<path d={mapPath(land)||''} fill="#a3af8e" stroke="#798a68" strokeWidth=".8" filter="url(#map-pencil)"/>}
          <g aria-hidden="true">
            {onMap.map(p=>Math.hypot(p.x-p.ax,p.y-p.ay)>10&&<line key={p.l.id} x1={p.ax} y1={p.ay} x2={p.x} y2={p.y} stroke="#a96154" strokeWidth=".8" strokeDasharray="2 3" opacity=".6"/>)}
            {pins.map(p=><g key={p.c.id}><circle cx={p.ax} cy={p.ay} r="3.2" fill="#a96154"/>{p.label&&<text x={p.ax} y={p.ay+15} textAnchor="middle" className="globe-city-label">{p.c.name}</text>}</g>)}
          </g>
          {onMap.map((p,i)=><Envelope key={p.l.id} {...p} i={i} focusId={focusId} big onSelect={onSelect}/>)}
        </g>
        <rect x={FRAME.x} y={FRAME.y} width={FRAME.w} height={FRAME.h} rx="10" fill="none" stroke="#8f987f" strokeWidth="1.3"/>
      </g>}
    </svg>
    {mapError&&<p role="status">The map could not load. Try refreshing the page.</p>}


    <Artwork kind="star" className="globe-star"/>
  </div>
}
