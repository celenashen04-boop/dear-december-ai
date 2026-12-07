'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { geoOrthographic, geoPath, geoGraticule10, geoDistance } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';
import { Artwork } from './Artwork';
import { cities, emotions, type Letter } from '../lib/data';
import { shownFeelings } from '../lib/feelings';
export default function Globe({letters,onSelect,focusId,center}:{letters:Letter[];onSelect:(letter:Letter)=>void;focusId?:string;center?:[number,number]}){
  const [land,setLand]=useState<GeoPermissibleObjects|null>(null);
  const [angle,setAngle]=useState<[number,number]>([-12,-18]);
  const [mapError,setMapError]=useState(false);
  const drag=useRef<{x:number;y:number;angle:[number,number];moved:boolean}|null>(null);
  useEffect(()=>{const ac=new AbortController();fetch('/data/land.json',{signal:ac.signal}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>setLand(data as GeoPermissibleObjects)).catch(e=>{if(e.name!=='AbortError')setMapError(true)});return()=>ac.abort()},[]);
  useEffect(()=>{const letter=letters.find(l=>l.id===focusId);const city=cities.find(c=>c.id===letter?.cityId);if(city)setAngle([-city.lng,-city.lat]);},[focusId,letters]);
  // Turn to a place picked in the search box.
  useEffect(()=>{if(center)setAngle([-center[0],Math.max(-70,Math.min(70,-center[1]))])},[center]);
  const projection=useMemo(()=>geoOrthographic().scale(242).translate([300,285]).rotate([angle[0],angle[1]]).clipAngle(90).precision(.4),[angle]);
  const path=useMemo(()=>geoPath(projection),[projection]);
  const visible=letters.filter(l=>{const c=cities.find(c=>c.id===l.cityId);return c&&geoDistance([c.lng,c.lat],[-angle[0],-angle[1]])<1.48});
  return <div className="globe-container">
    <svg className="globe-svg" viewBox="0 0 600 580" role="img" tabIndex={0} aria-label="Interactive world globe with letters placed by city. Drag to rotate, or use the arrow keys."
      onKeyDown={e=>{const k:Record<string,[number,number]>={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,12],ArrowDown:[0,-12]};const m=k[e.key];if(!m)return;e.preventDefault();setAngle(a=>[a[0]+m[0],Math.max(-70,Math.min(70,a[1]+m[1]))])}}
      onPointerDown={e=>{if((e.target as Element).closest('[role="button"]'))return;drag.current={x:e.clientX,y:e.clientY,angle,moved:false};e.currentTarget.setPointerCapture(e.pointerId)}}
      onPointerMove={e=>{if(!drag.current)return;const dx=e.clientX-drag.current.x,dy=e.clientY-drag.current.y;drag.current.moved=Math.abs(dx)+Math.abs(dy)>5;setAngle([drag.current.angle[0]+dx*.45,Math.max(-70,Math.min(70,drag.current.angle[1]-dy*.35))])}}
      onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{drag.current=null}}>
      <defs><radialGradient id="ocean" cx="38%" cy="30%"><stop offset="0" stopColor="#f5f2e8"/><stop offset="1" stopColor="#e9e8db"/></radialGradient><filter id="map-pencil"><feTurbulence baseFrequency=".04" numOctaves="3" seed="6" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.6"/></filter></defs>
      <ellipse cx="300" cy="553" rx="165" ry="9" fill="#4e5845" opacity=".045"/>
      <circle cx="300" cy="285" r="248" stroke="#a2a58a" strokeWidth=".75" strokeDasharray="2 6" fill="none"/>
      <path d={path({type:'Sphere'})||''} fill="url(#ocean)" stroke="#8f987f" strokeWidth="1.3"/>
      <path d={path(geoGraticule10())||''} fill="none" stroke="#a8ad95" strokeWidth=".6" opacity=".5"/>
      {land&&<path d={path(land)||''} fill="#a3af8e" stroke="#798a68" strokeWidth=".8" filter="url(#map-pencil)"/>}
      {visible.map((l,i)=>{const c=cities.find(c=>c.id===l.cityId)!;const p=projection([c.lng,c.lat])!;const offset=letters.filter(x=>x.cityId===l.cityId).findIndex(x=>x.id===l.id);return <g key={l.id} transform={`translate(${p[0]+(offset%3)*17-8},${p[1]-Math.floor(offset/3)*19})`} role="button" tabIndex={0} aria-label={`Read ${l.createdAt?'a letter':'an example letter'} from ${c.name}`} onClick={()=>onSelect(l)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(l)}}} className="globe-letter">
        <title>{c.name} · {shownFeelings(l).map(f=>emotions.find(e=>e.id===f)?.label).join(', ')}</title>
        <g className="floating-letter" style={{animationDelay:`-${i*.6}s`}}><ellipse cx="0" cy="12" rx="13" ry="3" fill="#384b30" opacity=".13"/><rect x="-18" y="-17" width="36" height="25" rx="2" fill="#fffaf0" stroke="#a96154" strokeWidth="1.1"/><path d="M-18-16L0-2L18-16M-17 7L-6-3M17 7L6-3" stroke="#b67b6c" fill="none" strokeWidth=".8"/>{shownFeelings(l).map((f,i,all)=><circle key={f} cx={(i-(all.length-1)/2)*7} cy="-2" r={all.length>1?2.6:3} fill={emotions.find(e=>e.id===f)?.color}/>)}{l.id===focusId&&<circle cy="-4" r="28" className="new-letter-ring" fill="none" stroke="#ae6254" strokeDasharray="3 5"/>}</g>
      </g>})}
    </svg>
    {mapError&&<p role="status">The map could not load. Try refreshing the page.</p>}
    
    
    <Artwork kind="star" className="globe-star"/>
  </div>
}
