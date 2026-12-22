import {crest} from './identity.js';
// Accept only the fields printed on the card. No profile, avatar or account identifiers.
export async function rankStory({school,rank,rating,scope}) {
    const personal=scope==='school';
    const group=scope==='state'?'in the state':'within 50 miles';
    const alt=(personal?'I’m #'+rank+' at '+school:school+' is #'+rank+' '+group)+' · '+rating+' Elo';
    const brain=new Image();
    brain.src='/quiz/brain.svg';
    await Promise.allSettled([brain.decode(),document.fonts.load('80px QuizJua')]);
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
    const label=(text,y,size,color=ink,width=850)=>{
        ctx.font=size+'px QuizJua, sans-serif';
        ctx.fillStyle=color;
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        ctx.fillText(text,540,y,width);
    };
    box(0,0,1080,1920,0,mint);
    for(const [x,y,size] of [[130,355,46],[917,292,25],[925,1525,57],[160,1610,32]]){
        box(x-size,y-7,size*2,14,7,ink);
        box(x-7,y-size,14,size*2,7,ink);
    }
    box(68,481,960,942,88,ink);
    box(52,460,960,942,88,ink);
    box(62,470,940,922,80,'#ffffff');
    if (personal) {
        if(brain.naturalWidth)ctx.drawImage(brain,442,291,196,196);
    } else {
        // A local crest also works for schools whose directory logo cannot be exported to canvas.
        const {base,trim,letters,path,star}=crest(school);
        const shield=new Path2D(path);
        ctx.save();
        ctx.translate(430,275);
        ctx.scale(2.2,2.2);
        ctx.fillStyle=base;
        ctx.fill(shield);
        ctx.lineWidth=5;
        ctx.strokeStyle=ink;
        ctx.stroke(shield);
        ctx.fillStyle=trim;
        ctx.fill(new Path2D(star));
        ctx.translate(8,8);
        ctx.scale(.84,.84);
        ctx.strokeStyle=trim;
        ctx.lineWidth=4;
        ctx.stroke(shield);
        ctx.restore();
        label(letters,373,86,trim,146);
    }
    label('Smartest School',587,60);
    label(personal?'I’m ranked':'We’re ranked',737,69,'#28695f');
    label('#'+rank,928,346);
    // Reserve two lines for long school names. The Story UI covers the top and bottom.
    const title=personal?'at '+school:school;
    ctx.font='74px QuizJua, sans-serif';
    if(ctx.measureText(title).width>840 && title.includes(' ')){
        const words=title.split(' ');
        let i=1;
        while(i<words.length-1 && words.slice(0,i).join(' ').length<title.length/2-3)i++;
        label(words.slice(0,i).join(' '),1110,64);
        label(words.slice(i).join(' '),1180,64);
    }else label(title,1148,74);
    if(!personal)label(group,1270,61,'#28695f');
    else label('in 1v1 trivia',1270,61,'#28695f');
    box(342,1344,396,118,59,ink);
    box(351,1353,378,100,50,orange);
    label(rating+' Elo',1409,57);
    label('validapp.lol/quiz',1586,53);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw Error('Image unavailable');
    return {alt,file:new File([blob],'smartest-school.png',{type:'image/png'})};
}
