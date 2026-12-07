import React from 'react';

type Point = { x:number; y:number };
type Props = {
  layersText:string;
  palette:Record<string,string>;
  selectedLayer:number;
  selectedCell:{x:number;z:number}|null;
  onCellSelect:(cell:{x:number;z:number})=>void;
};

const TILE_WIDTH=30;
const TILE_DEPTH=16;
const BLOCK_HEIGHT=18;
const PAD=28;

function blockColor(block:string):string{
  const id=block.replace(/^minecraft:/,'');
  const known:Record<string,string>={
    stone:'#89939d',cobblestone:'#737c87',stone_bricks:'#8b9298',deepslate:'#515b66',
    grass_block:'#6f9f54',dirt:'#8b6747',coarse_dirt:'#98704b',sand:'#d6c17f',
    sandstone:'#d0b77c',oak_planks:'#b48755',spruce_planks:'#805b3f',birch_planks:'#d5c58d',
    bricks:'#a65c4e',glass:'#a5d6e6',water:'#4d8ec9',oak_log:'#8b6945',
    oak_leaves:'#4b8b4b',snow_block:'#e5edf2',white_wool:'#e6e5dc',blackstone:'#393943',
    gold_block:'#e4bb3d',iron_block:'#c4c8ca',diamond_block:'#54c7bb',glowstone:'#dfad52',
  };
  return known[id]||'#8a91a0';
}
function shade(hex:string,amount:number):string{
  const value=Number.parseInt(hex.slice(1),16);
  const r=Math.max(0,Math.min(255,((value>>16)&255)+amount));
  const g=Math.max(0,Math.min(255,((value>>8)&255)+amount));
  const b=Math.max(0,Math.min(255,(value&255)+amount));
  return '#'+[r,g,b].map(part=>part.toString(16).padStart(2,'0')).join('');
}
function polygon(points:Point[]):string{
  return points.map(point=>point.x.toFixed(1)+','+point.y.toFixed(1)).join(' ');
}

export default function MinecraftVoxelPreview({layersText,palette,selectedLayer,selectedCell,onCellSelect}:Props){
  const source=layersText.trim();
  if(!source)return <div className="minecraft-voxel-empty">Katman eklediğinde izometrik dünya burada görünür.</div>;
  const layers=source.split(/\r?\n\s*\r?\n/).map(section=>section.split(/\r?\n/).map(row=>row.trim()));
  const width=layers[0]?.[0]?.length||0;
  const depth=layers[0]?.length||0;
  const valid=layers.length<=8&&width>=1&&width<=32&&depth>=1&&depth<=32&&
    layers.every(layer=>layer.length===depth&&layer.every(row=>row.length===width&&/^[A-Z0-9.]+$/.test(row)));
  if(!valid)return <div className="minecraft-voxel-empty invalid">Önizleme için 1–8 katman, 1–32 × 1–32 eşit boyutlu A–Z / 0–9 / . hücreleri kullan.</div>;

  const project=(x:number,y:number,z:number):Point=>({
    x:PAD+(x-z)*TILE_WIDTH/2+depth*TILE_WIDTH/2,
    y:PAD+(x+z)*TILE_DEPTH/2+(layers.length-y)*BLOCK_HEIGHT,
  });
  const blocks:Array<{x:number;z:number;y:number;symbol:string}>=[];
  for(let y=0;y<layers.length;y++){
    for(let z=0;z<depth;z++){
      for(let x=0;x<width;x++){
        const symbol=layers[y][z][x];
        if(symbol!=='.')blocks.push({x,z,y,symbol});
      }
    }
  }
  blocks.sort((a,b)=>(a.x+a.z)-(b.x+b.z)||a.y-b.y||a.x-b.x);
  const viewWidth=PAD*2+(width+depth)*TILE_WIDTH/2;
  const viewHeight=PAD*2+(width+depth)*TILE_DEPTH/2+layers.length*BLOCK_HEIGHT;
  const floorCells=Array.from({length:width*depth},(_,index)=>({x:index%width,z:Math.floor(index/width)}))
    .sort((a,b)=>(a.x+a.z)-(b.x+b.z)||a.x-b.x);
  const selectedBase=selectedCell?project(selectedCell.x,selectedLayer+1,selectedCell.z):null;
  const selectedTop=selectedCell?[
    selectedBase!,
    project(selectedCell.x+1,selectedLayer+1,selectedCell.z),
    project(selectedCell.x+1,selectedLayer+1,selectedCell.z+1),
    project(selectedCell.x,selectedLayer+1,selectedCell.z+1),
  ]:[];

  return <div className="minecraft-voxel-frame">
    <svg viewBox={'0 0 '+viewWidth+' '+viewHeight} role="img" aria-label={width+' by '+depth+' by '+layers.length+' Minecraft voxel map preview'}>
      <defs><linearGradient id="minecraftVoxelSky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#192b40"/><stop offset="1" stopColor="#0c1421"/></linearGradient></defs>
      <rect width={viewWidth} height={viewHeight} rx="10" fill="url(#minecraftVoxelSky)"/>
      {floorCells.map(cell=>{
        const p=[project(cell.x,0,cell.z),project(cell.x+1,0,cell.z),project(cell.x+1,0,cell.z+1),project(cell.x,0,cell.z+1)];
        return <polygon key={'floor-'+cell.x+'-'+cell.z} points={polygon(p)} fill="#71849b" fillOpacity=".035" stroke="#8fa4bd" strokeOpacity=".19" strokeWidth=".7" role="button" tabIndex={0} aria-label={'Boş harita hücresi X '+cell.x+', Z '+cell.z+' seç'} onClick={()=>onCellSelect(cell)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onCellSelect(cell);}}} style={{cursor:'crosshair'}}/>
      })}
      {blocks.map(block=>{
        const blockId=palette[block.symbol];
        const base=blockColor(typeof blockId==='string'?blockId:'');
        const northWest=[project(block.x,block.y+1,block.z),project(block.x+1,block.y+1,block.z),project(block.x+1,block.y+1,block.z+1),project(block.x,block.y+1,block.z+1)];
        const east=[project(block.x+1,block.y,block.z),project(block.x+1,block.y,block.z+1),project(block.x+1,block.y+1,block.z+1),project(block.x+1,block.y+1,block.z)];
        const south=[project(block.x,block.y,block.z+1),project(block.x+1,block.y,block.z+1),project(block.x+1,block.y+1,block.z+1),project(block.x,block.y+1,block.z+1)];
        return <g key={block.x+'-'+block.z+'-'+block.y} role="button" tabIndex={0} aria-label={'X '+block.x+', Z '+block.z+', katman '+(block.y+1)+', blok '+block.symbol} onClick={()=>onCellSelect({x:block.x,z:block.z})} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onCellSelect({x:block.x,z:block.z});}}} style={{cursor:'pointer'}}>
          <polygon points={polygon(south)} fill={shade(base,-30)} stroke="#1b2634" strokeOpacity=".55" strokeWidth=".6"/>
          <polygon points={polygon(east)} fill={shade(base,-48)} stroke="#1b2634" strokeOpacity=".55" strokeWidth=".6"/>
          <polygon points={polygon(northWest)} fill={base} stroke="#b9c8d8" strokeOpacity=".34" strokeWidth=".65"/>
          {selectedCell?.x===block.x&&selectedCell?.z===block.z&&block.y===selectedLayer&&<polygon points={polygon(northWest)} fill="none" stroke="#f5d76e" strokeWidth="2.6"/>}
        </g>;
      })}
      {selectedCell&&<polygon points={polygon(selectedTop)} fill="#f5d76e" fillOpacity=".15" stroke="#ffe38a" strokeWidth="2.3" strokeDasharray="4 2" pointerEvents="none"/>}
      <text x="12" y={viewHeight-10} fill="#a9bad0" fontSize="10">{width}×{depth} · {layers.length} katman · {blocks.length} blok</text>
    </svg>
  </div>;
}
