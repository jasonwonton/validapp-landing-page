import {crest} from './identity.js';

// Never put an opaque cross-origin image on the canvas. A missing CORS grant,
// broken URL or slow CDN should leave a usable initials badge.
export async function schoolLogo(src){
    if(!src || !/^(https:\/\/|\/[^/])/.test(src))return null;
    const logo=new Image();
    logo.crossOrigin='anonymous';
    logo.src=src;
    let timeout;
    try{
        return await Promise.race([
            logo.decode().then(()=>logo),
            new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),900);})
        ]);
    }catch{return null;}
    finally{clearTimeout(timeout);}
}

// The school's logo, or its letters on a shield when there is none to draw.
export function badge(ctx,school,logo,x,y,size){
    const half=size/2, unit=size/108;
    if(logo){
        const scale=size/Math.max(logo.naturalWidth,logo.naturalHeight);
        const w=logo.naturalWidth*scale, h=logo.naturalHeight*scale;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x+half,y+half,half,0,2*Math.PI);
        ctx.clip();
        ctx.drawImage(logo,x+half-w/2,y+half-h/2,w,h);
        ctx.restore();
        return;
    }
    const {base,trim,letters,path,star}=crest(school);
    const shield=new Path2D(path);
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(size/100,size/100);
    ctx.fillStyle=base;
    ctx.fill(shield);
    ctx.lineWidth=5;
    ctx.strokeStyle='#14152a';
    ctx.stroke(shield);
    ctx.fillStyle=trim;
    ctx.fill(new Path2D(star));
    ctx.translate(8,8);
    ctx.scale(.84,.84);
    ctx.strokeStyle=trim;
    ctx.stroke(shield);
    ctx.restore();
    ctx.font=42*unit+'px QuizJua, sans-serif';
    ctx.fillStyle=trim;
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillText(letters,x+half,y+50*unit,74*unit);
}

// Accept only the fields printed on the card. No profile links, photos or account identifiers.
export async function rankStory({school,rank,rating,scope,lines,average=false,weekly=false,level,logo}) {
    const personal=scope==='school';
    // An already open game may still call this lazy module with only its own rank.
    lines ??= [{name:personal?'Me':school,rank,rating,me:true}];
    const group=scope==='state'?'in the state':'within 50 miles';
    const kind={high:'High schools ',middle:'Middle schools '}[weekly && level] || '';
    const summary=(personal?'I’m #'+rank+' at '+school:school+' is #'+rank+' '+group)+' · '+rating+(weekly?' points this week':' Elo');
    const alt=lines.length<2?summary:summary+'. '+lines.map(row=>'#'+row.rank+' '+row.name+' '+row.rating).join(', ');
    const [mark]=await Promise.all([schoolLogo(logo),document.fonts.load('80px QuizJua').catch(()=>{})]);
    const canvas=document.createElement('canvas');
    canvas.width=1080;
    canvas.height=1920;
    const ctx=canvas.getContext('2d');
    const ink='#14152a', mint='#bcf7ea', orange='#ffb15e';
    const box=(x,y,w,h,r,color)=>{
        ctx.beginPath();
        ctx.roundRect(x,y,w,h,r);
        ctx.fillStyle=color;
        ctx.fill();
    };
    const label=(text,y,size,color=ink,width=850,x=540,align='center')=>{
        ctx.font=size+'px QuizJua, sans-serif';
        ctx.fillStyle=color;
        ctx.textAlign=align;
        ctx.textBaseline='middle';
        ctx.fillText(text,x,y,width);
    };
    const white='#fff', green='#164b43';
    box(0,0,1080,1920,0,mint);
    const title=personal?'at '+school:school;
    ctx.font='75px QuizJua, sans-serif';
    const wrap=ctx.measureText(title).width>915 && title.includes(' ');
    const height=159+123*lines.length;
    const top=(1920-(720+height+(wrap?70:0)))/2;
    badge(ctx,school,mark,264,top,108);
    label('Smartest School',top+56,63,ink,443,605);
    label((personal?'I’m #':'We’re #')+rank,top+244,198,ink,935);
    if(wrap){
        const words=title.split(' ');
        let i=1;
        while(i<words.length-1 && words.slice(0,i).join(' ').length<title.length/2-3)i++;
        label(words.slice(0,i).join(' '),top+397,68);
        label(words.slice(i).join(' '),top+467,68);
    }else label(title,top+397,75,ink,915);
    const panel=top+570+(wrap?70:0);
    label(personal?'In 1v1 trivia':kind?kind+group:scope==='state'?'In the state':'Within 50 miles',panel-93,51,green);
    box(74,panel+10,952,height+10,80,ink);
    box(64,panel-5,952,height+10,80,ink);
    box(73,panel+4,934,height-8,71,white);
    label(personal?'My school':'Schools',panel+69,45,green,380,135,'left');
    label(weekly?'This week':average?'Average Elo':'Elo',panel+69,45,green,380,945,'right');
    lines.forEach(({name,rank,rating,me},i)=>{
        const y=panel+119+123*i;
        if(me)box(99,y,882,114,39,orange);
        label('#'+rank,y+60,57,ink,135,135,'left');
        label(name,y+60,57,ink,485,280,'left');
        label(String(rating),y+60,57,ink,150,945,'right');
    });
    label('validapp.lol/quiz',panel+height+99,54);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw Error('Image unavailable');
    return {alt,file:new File([blob],'smartest-school.png',{type:'image/png'})};
}
