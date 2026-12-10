
// Conventional, bounded-memory enhancement; never modifies certificate artwork or text.
function pixHeroExportSize(g){
 const short=Math.min(g.outputWidth,g.outputHeight), scale=short<2000?Math.min(3,2000/short):1;
 const units=Math.max(1,Math.floor(Math.min(g.outputWidth/g.rw,g.outputHeight/g.rh)*scale));
 return {outputWidth:units*g.rw,outputHeight:units*g.rh};
}
function pixHeroSharpen(ctx,short,scale){
 if(scale<=1.05||short>=3000)return;
 const w=ctx.canvas.width,h=ctx.canvas.height;if(w<3||h<3)return;
 const strength=short<720?.20:short<1500?.16:.09, threshold=short<720?9:5;
 // Read narrow strips with a one-row halo; retain original boundary rows.
 const step=Math.max(1,Math.min(48,Math.floor(131072/w)));let prior=null;
 for(let y=0;y<h;y+=step){
  const n=Math.min(step,h-y),top=Math.max(0,y-1),bottom=Math.min(h,y+n+1);
  const input=ctx.getImageData(0,top,w,bottom-top),a=input.data,stride=w*4;
  if(prior)a.set(prior,0);
  prior=a.slice((y+n-1-top)*stride,(y+n-top)*stride);
  const out=ctx.createImageData(w,n);out.data.set(a.subarray((y-top)*stride,(y+n-top)*stride));
  for(let j=0;j<n;j++){if(y+j===0||y+j===h-1)continue;
   for(let x=1;x<w-1;x++){const i=((y+j-top)*w+x)*4,o=(j*w+x)*4;
    if(a[i+3]<250||a[i-1]<250||a[i+7]<250||a[i-stride+3]<250||a[i+stride+3]<250)continue;
    for(let c=0;c<3;c++){const v=a[i+c],avg=(a[i+c-4]+a[i+c+4]+a[i+c-stride]+a[i+c+stride])/4,d=v-avg;
     // Suppress small fluctuations on very small images, sharpen real edges conservatively.
     out.data[o+c]=Math.abs(d)>threshold?v+Math.max(-18,Math.min(18,d*strength)):short<720?v-d*.10:v;
    }
   }
  }ctx.putImageData(out,0,y);
 }
}
function pixHeroEnhanceCutout(image,scale){
 const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height,short=Math.min(w,h);
 if(scale<=1.05||short>=3000)return null;
 const factor=Math.min(scale,2,Math.sqrt(2000000/(w*h)));if(factor<=1.05)return null;
 const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*factor));c.height=Math.max(1,Math.round(h*factor));
 try{const ctx=c.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,c.width,c.height);pixHeroSharpen(ctx,short,factor);return c;}catch(e){c.width=c.height=1;return null;}
}
