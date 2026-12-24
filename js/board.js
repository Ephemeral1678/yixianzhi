/* Coordinates use a square reference surface. Nothing here contacts a provider. */
class FlatBoard{
  constructor(root,layout,onChange){
    this.root=root;this.restore(layout);this.onChange=()=>{this.edited=true;onChange();};this.active=null;
    $('#zoomOut').onclick=()=>this.change(-.055);
    $('#zoomIn').onclick=()=>this.change(.055);
    $('#resetLayout').onclick=()=>{this.restore([]);this.update(this.ids);onChange();};
    root.addEventListener('pointerdown',e=>{if(e.target===root)this.select(null);});
  }
  restore(layout){this.layout=layout||[];this.edited=!!this.layout.length;}
  select(id){
    this.active=id;
    for(const b of this.root.querySelectorAll('button'))b.setAttribute('aria-pressed',b.dataset.piece===id);
    $('#zoomIn').disabled=$('#zoomOut').disabled=!id;
  }
  front(id){
    const order=[...this.layout].sort((a,b)=>a.z-b.z).filter(p=>p.id!==id);
    order.push(this.layout.find(p=>p.id===id));order.forEach((p,i)=>{p.z=i+1;this.paint(p);});
    this.select(id);
  }
  change(scale=0,x=0,y=0){
    const p=this.layout.find(p=>p.id===this.active);if(!p)return;
    p.w=Math.min(.85,Math.max(.16,p.w+scale));p.x+=x;p.y+=y;
    this.paint(p);this.onChange();
  }
  paint(p){
    const el=this.nodes.get(p.id);
    const clamp=v=>Math.min(1-p.w/2,Math.max(p.w/2,v));
    p.x=clamp(p.x);p.y=clamp(p.y);
    Object.assign(el.style,{left:p.x*100+'%',top:p.y*100+'%',width:p.w*100+'%',height:p.w*100+'%',zIndex:p.z});
  }
  update(ids){
    if(this.dragging&&this.ids.join()===ids.join())return;this.dragging=false;
    const list=ids.map(itemById).filter(Boolean);
    if(!this.edited)this.layout=[];
    this.ids=list.map(it=>it.id);
    const compact=list.length>3,defaults={
      上衣:[.28,.29,.52],下装:[.72,.50,.55],鞋子:[.27,.77,.4],连体裙:[.64,.45,.68],
      外套:[.24,.26,.45],包包:[.19,.60,.32],配饰:[.78,.18,.28]
    };
    if(compact)Object.assign(defaults,{上衣:[.49,.26,.37],下装:[.73,.6,.48],鞋子:[.31,.83,.3],外套:[.22,.23,.42],包包:[.2,.57,.26],连体裙:[.62,.46,.58]});
    this.root.replaceChildren();this.nodes=new Map();
    if(!list.length)this.root.innerHTML='<div class="empty-board">'+uiIcon('hanger')+'<b>挑几件，搭一套</b><span>点「选衣服」添加单品，拖动调整位置</span></div>';
    this.layout=list.map((it,i)=>{
      const [x,y,w]=list.length===1?[.5,.5,.76]:defaults[it.cat]||[.5,.5,.36];
      const p={...(this.layout.find(v=>v.id===it.id)||{id:it.id,x,y,w,z:i+1})};
      const b=document.createElement('button');b.dataset.piece=it.id;b.setAttribute('aria-label','移动或缩放'+it.name);
      b.innerHTML=itemImg(it);this.root.append(b);this.nodes.set(it.id,b);this.paint(p);
      let drag;
      b.onpointerdown=e=>{
        if(!e.isPrimary||e.button!==0)return;
        this.dragging=true;b.setPointerCapture(e.pointerId);this.front(it.id);
        drag={pointer:e.pointerId,x:p.x,y:p.y,cx:e.clientX,cy:e.clientY};
      };
      b.onpointermove=e=>{
        if(!drag||drag.pointer!==e.pointerId)return;
        const side=this.root.clientWidth;if(!side)return;
        p.x=drag.x+(e.clientX-drag.cx)/side;p.y=drag.y+(e.clientY-drag.cy)/side;this.paint(p);
      };
      b.onlostpointercapture=()=>{if(drag){drag=null;this.dragging=false;this.onChange();}};
      b.onkeydown=e=>{
        const delta={ArrowLeft:[0,-.025,0],ArrowRight:[0,.025,0],ArrowUp:[0,0,-.025],ArrowDown:[0,0,.025],'+':[.05],'-':[-.05],Enter:[0],' ':[0]}[e.key];
        if(delta){e.preventDefault();this.front(it.id);this.change(...delta);}
      };
      return p;
    });
    this.select(this.ids.includes(this.active)?this.active:null);
  }
  positions(){return this.layout.map(p=>({...p}));}
  async snapshot(items,positions){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=920;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#f5f5f2';ctx.fillRect(0,0,920,920);
    for(const p of positions.sort((a,b)=>a.z-b.z)){
      const it=items.find(v=>v.id===p.id);const img=new Image();
      img.src=await MediaCache.url(it.dataUrl||'assets/real/'+it.id+'.png');
      try{await img.decode();}catch{if(it.dataUrl)throw Error('请先加载完整衣物照片');img.src='assets/real/'+it.id+'.jpg';await img.decode();}
      const scale=p.w*920/Math.max(img.naturalWidth,img.naturalHeight),w=img.naturalWidth*scale,h=img.naturalHeight*scale;
      ctx.drawImage(img,p.x*920-w/2,p.y*920-h/2,w,h);
    }
    return canvas.toDataURL('image/jpeg',.87);
  }
}
