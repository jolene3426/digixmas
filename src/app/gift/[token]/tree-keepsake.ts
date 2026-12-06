import type { Gift } from "../../studio/gifts";
import { toCanvas } from "html-to-image";
import { christmasDays, treeAsset, treeCrop, treeLights } from "./tree-state";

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

export async function createTreeKeepsake(room: HTMLElement, tree: HTMLElement, date: string, lang: "en"|"zh", gifts: (Gift|null)[]) {
  const titleFace=lang==="zh"?"Receiver Marker":"Comic CAT";
  const bodyFace=lang==="zh"?"Calendar Huninn":"Calendar Manrope";
  await Promise.all([document.fonts.load(`28px "${titleFace}"`),document.fonts.load(`15px "${bodyFace}"`)]);
  const [paper, vertical, horizontal, artwork] = await Promise.all([
    loadImage("/v14/sender-landing/wallpaper.png"),loadImage("/v14/sender-landing/frame.png"),
    loadImage("/v14/sender-landing/frame-horizontal.png"),loadImage(treeAsset),
  ]);
  const viewport=room.getBoundingClientRect(), stage=tree.getBoundingClientRect();
  const unit=900/viewport.width, canvas=document.createElement("canvas");
  canvas.width=900;canvas.height=Math.round((viewport.height+56)*unit);
  const ctx=canvas.getContext("2d");
  if(!ctx||!stage.width)throw Error("Tree canvas unavailable");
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
  const x=(stage.left-viewport.left)*unit,y=(stage.top-viewport.top+27)*unit;
  const tw=stage.width*unit,th=stage.height*unit;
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
    const pixels=await toCanvas(visible,{pixelRatio:2,skipFonts:true,style:{transform:"none"}});
    return {pixels,element,visible,gift:gifts.filter(Boolean)[index]};
  }));
  for(const {pixels,element,visible,gift} of items){
    ctx.save();
    ctx.translate(x+tw*parseFloat(element.style.left)/100,y+th*parseFloat(element.style.top)/100);
    ctx.rotate(parseFloat(element.style.getPropertyValue("--tilt"))*Math.PI/180);
    const w=visible.offsetWidth*unit,h=visible.offsetHeight*unit;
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
  const remaining=christmasDays(date);
  const titleFont=`${(remaining?25:32)*unit}px "${titleFace}"`,bodyFont=`${15*unit}px "${bodyFace}"`;
  const title=remaining?(lang==="zh"?`距離聖誕節還有 ${remaining} 天`:`${remaining} days until Christmas`):(lang==="zh"?"聖誕快樂！":"Merry Christmas!");
  ctx.font=titleFont;
  const lines=(remaining&&ctx.measureText(title).width>tw*1.06?(lang==="zh"?["距離聖誕節",`還有 ${remaining} 天`]:[`${remaining} days until`,"Christmas"]):[title])
    .map(line=>({line,font:titleFont,gap:remaining?5:10}));
  if(!remaining)for(const line of lang==="zh"?["一起繼續創造更多美好回憶"]:["Cheers to making","more memories together"])lines.push({line,font:bodyFont,gap:5});
  ctx.fillStyle="#f8f6f1";
  let bottom=y-(remaining?28:23)*unit;
  for(const {line,font,gap} of lines.reverse()){
    ctx.font=font;
    const metrics=ctx.measureText(line),fit=Math.min(1,tw*1.06/(metrics.actualBoundingBoxLeft+metrics.actualBoundingBoxRight));
    const baseline=bottom-metrics.actualBoundingBoxDescent;
    ctx.save();ctx.translate(x+tw/2,baseline);ctx.scale(fit,1);
    ctx.fillText(line,(metrics.actualBoundingBoxLeft-metrics.actualBoundingBoxRight)/2,0);
    ctx.restore();bottom=baseline-metrics.actualBoundingBoxAscent-gap*unit;
  }
  ctx.fillStyle="#f8f6f1"; ctx.textAlign="center";
  ctx.font=`${15*unit}px "Calendar Manrope", sans-serif`;
  ctx.fillText("https://digi-xmas.com", width/2, height-28*unit);
  return canvas.toDataURL("image/jpeg",.94);
}
