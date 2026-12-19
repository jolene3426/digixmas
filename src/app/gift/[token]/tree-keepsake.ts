import { exportViewport } from "./export-viewport";
import type { Gift } from "../../studio/gifts";
import { toShareCanvas } from "./share-canvas";
import { treeAsset, treeCrop, treeLights } from "./tree-state";

async function loadImage(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

function drawFrame(ctx: CanvasRenderingContext2D, vertical: HTMLImageElement, horizontal: HTMLImageElement, edge: number) {
  const { width, height } = ctx.canvas;
  for (const [wide, reverse] of [[false,false],[false,true],[true,false],[true,true]]) {
    const image=wide?horizontal:vertical;
    const unit=edge*1.22;
    const w=wide?unit*image.width/image.height:unit;
    const h=wide?unit:unit*image.height/image.width;
    ctx.save();
    if(reverse){ctx.translate(wide?0:width,wide?height:0);ctx.scale(wide?1:-1,wide?-1:1);}
    ctx.beginPath();ctx.rect(0,0,wide?width:edge,wide?edge:height);ctx.clip();
    for(let offset=0;offset<(wide?width:height);offset+=wide?w:h)ctx.drawImage(image,wide?offset:edge-w,wide?edge-h:offset,w,h);
    ctx.restore();
  }
}

export async function createKeepsakeBackground() {
  const [paper, vertical, horizontal, logo] = await Promise.all([
    loadImage("/v14/final-art/wallpaper.webp"),loadImage("/v14/final-art/frame-edge.webp"),
    loadImage("/v14/final-art/frame-cross.webp"),loadImage("/v14/sender-landing/title.webp"),
  ]);
  const viewport=exportViewport();
  const unit=3, canvas=document.createElement("canvas");
  canvas.width=viewport.width*unit;canvas.height=viewport.height*unit;
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("Tree canvas unavailable");
  const {width,height}=canvas;
  ctx.fillStyle="#f8f6f1";ctx.fillRect(0,0,width,height);
  ctx.globalAlpha=.04;
  const repeat=width*paper.height/paper.width;
  for(let y=0;y<height;y+=repeat)ctx.drawImage(paper,0,y,width,repeat);
  ctx.globalAlpha=1;
  const dim=ctx.createRadialGradient(width/2,height*.46,height*.10,width/2,height*.46,height*.65);
  dim.addColorStop(0,"#74524332");dim.addColorStop(.55,"#67463591");dim.addColorStop(1,"#402012e5");
  ctx.fillStyle=dim;ctx.fillRect(0,0,width,height);
  drawFrame(ctx,vertical,horizontal,18*unit);
  ctx.fillStyle="#63391f36";ctx.fillRect(0,0,width,height);
  const logoHeight=22*unit, logoWidth=logo.naturalWidth/logo.naturalHeight*logoHeight;
  ctx.drawImage(logo,(width-logoWidth)/2,25*unit,logoWidth,logoHeight);
  return {ctx,canvas,viewport,width,height,unit};
}

export function drawKeepsakeUrl(ctx: CanvasRenderingContext2D) {
  const {width,height}=ctx.canvas;
  ctx.fillStyle="#f8f6f1"; ctx.textAlign="center";
  ctx.font=`${15*3}px "Calendar Manrope", sans-serif`;
  ctx.fillText("https://digi-xmas.com", width/2, height-28*3);
}

export async function createTreeKeepsake(tree: HTMLElement, lang: "en"|"zh", gifts: (Gift|null)[], copy: {title: string; subtitle: string}, complete: boolean) {
  const titleFace=lang==="zh"?"Receiver Marker":"Comic CAT";
  const bodyFace=lang==="zh"?"Calendar Huninn":"Calendar Manrope";
  await Promise.all([document.fonts.load(`28px "${titleFace}"`),document.fonts.load(`15px "${bodyFace}"`)]);
  const [{ctx,canvas,viewport,width,height,unit},artwork]=await Promise.all([createKeepsakeBackground(),loadImage(treeAsset)]);
  const stage=tree.getBoundingClientRect();
  if (!stage.width) throw Error("Tree canvas unavailable");
  const tw=Math.min(stage.width,viewport.width-54,(viewport.height-270)*.78)*unit;
  const th=tw*stage.height/stage.width;
  const x=(width-tw)/2,y=(height-th)/2+27*unit;
  const ornamentScale=tw/stage.width;
  ctx.drawImage(artwork,...treeCrop,x,y,tw,th);
  treeLights.forEach(([lx,ly],i)=>{
    const px=x+tw*lx/100,py=y+th*ly/100,r=i===0?25:10;
    const glow=ctx.createRadialGradient(px,py,0,px,py,r);
    glow.addColorStop(0,"#fff4cf");glow.addColorStop(.22,"#ffe5a6bf");glow.addColorStop(1,"#ffcf6800");
    ctx.fillStyle=glow;ctx.fillRect(px-r,py-r,r*2,r*2);
    if(i%3===0){ctx.beginPath();for(let k=0;k<8;k++){
      const angle=k*Math.PI/4, size=r*(k%2?.12:.7);
      ctx.lineTo(px+Math.cos(angle)*size,py+Math.sin(angle)*size);
    }ctx.closePath();ctx.fillStyle="#fff5d5";ctx.fill();}
  });
  const items=await Promise.all([...tree.querySelectorAll<HTMLElement>(".r07-ornament")].map(async (element,index)=>{
    const visible=element.querySelector<HTMLElement>(".r07-visible");
    if(!visible)throw Error("Missing ornament");
    const pixels=await toShareCanvas(visible,{pixelRatio:2,skipFonts:true,style:{transform:"none"}});
    return {pixels,element,visible,gift:gifts.filter(Boolean)[index]};
  }));
  for(const {pixels,element,visible,gift} of items){
    ctx.save();
    ctx.translate(x+tw*parseFloat(element.style.left)/100,y+th*parseFloat(element.style.top)/100);
    ctx.rotate(parseFloat(element.style.getPropertyValue("--tilt"))*Math.PI/180);
    const w=visible.offsetWidth*ornamentScale,h=visible.offsetHeight*ornamentScale;
    ctx.drawImage(pixels,-w/2,-h/2,w,h);
    if(gift?.type==="letter"){
      ctx.save();ctx.beginPath();ctx.rect(-w*.31,-h*.37,w*.62,h*.38);ctx.clip();
      const size=h*.048;ctx.font=`${size}px "${lang==="zh"?"Calendar Huninn":"Calendar Manrope"}"`;ctx.fillStyle="#63391f";
      const tokens=lang==="zh"?[...gift.text]:gift.text.split(/(\s+)/);
      let line="",baseline=-h*.29;
      for(const token of tokens){
        if(token.includes("\n")||ctx.measureText(line+token).width>w*.59){ctx.fillText(line,-w*.29,baseline);baseline+=size*1.3;line=token.trimStart();}
        else line+=token;
      }
      ctx.fillText(line,-w*.29,baseline);ctx.textAlign="right";ctx.fillText(gift.signature,w*.29,Math.min(baseline+size*1.6,h*.001));
      ctx.restore();
    }
    ctx.restore();
  }
  const titleFont=`${(complete?32:25)*unit}px "${titleFace}"`,bodyFont=`${15*unit}px "${bodyFace}"`;
  const lines=[{line:copy.title,font:titleFont,gap:complete?10:5},
    ...copy.subtitle.split("\n").map(line=>({line,font:bodyFont,gap:5}))];
  ctx.fillStyle="#f8f6f1";
  let bottom=y-(complete?23:28)*unit;
  for(const {line,font,gap} of lines.reverse()){
    ctx.font=font;
    const metrics=ctx.measureText(line),fit=Math.min(1,tw*1.06/(metrics.actualBoundingBoxLeft+metrics.actualBoundingBoxRight));
    const baseline=bottom-metrics.actualBoundingBoxDescent;
    ctx.save();ctx.translate(x+tw/2,baseline);ctx.scale(fit,1);
    ctx.fillText(line,(metrics.actualBoundingBoxLeft-metrics.actualBoundingBoxRight)/2,0);
    ctx.restore();bottom=baseline-metrics.actualBoundingBoxAscent-gap*unit;
  }
  drawKeepsakeUrl(ctx);
  return canvas.toDataURL("image/jpeg",.94);
}
