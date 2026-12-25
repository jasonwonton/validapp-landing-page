import {schoolLogo, badge} from './rank-story.js';
import {CROSS, seconds, tilesLine} from './tiles.js';

// Your score as a picture for a Story. It carries a school at most, never a name or a photo.
export async function challengeStory({tiles, school}) {
    const brain = new Image();
    brain.src = '/quiz/brain.svg';
    const [logo] = await Promise.all([schoolLogo(school?.logo),brain.decode(),document.fonts.load('80px QuizJua').catch(()=>{})]);
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    const ink = '#080b0e';
    const box = (x,y,w,h,r,color) => {
        ctx.beginPath();
        ctx.roundRect(x,y,w,h,r);
        ctx.fillStyle = color;
        ctx.fill();
    };
    const dot = (x,y,r) => {
        ctx.beginPath();
        ctx.arc(x,y,r,0,2*Math.PI);
        ctx.fillStyle = '#a6efe8';
        ctx.fill();
    };
    const label = (text,x,y,size,width,align = 'center') => {
        ctx.font = size + 'px QuizJua, sans-serif';
        ctx.fillStyle = ink;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.fillText(text,x,y,width);
    };
    box(0,0,1080,1920,0,'#ccf7f4');
    dot(1000,110,277);
    dot(70,1770,319);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(396,172,288,288,61);
    ctx.clip();
    ctx.drawImage(brain,396,172,288,288);
    ctx.restore();
    label('Smartest School',540,532,64,920);
    label('Can you',540,680,161,960);
    label('beat me?',540,846,161,960);
    tiles.forEach((tile,i) => {
        const x = 72 + 191.75*i, y = 980, side = 169;
        box(x+8,y+11,side,side,47,'#000');
        box(x,y,side,side,47,'#000');
        box(x+8,y+8,side-16,side-16,39,tile === null ? '#003f42' : '#6fdc86');
        if (tile !== null) return label(seconds(tile)+'s',x+side/2,y+side/2+3,tile > 99 ? 48 : 55,side-24);
        ctx.save();
        ctx.translate(x+side/2-36,y+side/2-36);
        ctx.scale(3,3);
        ctx.lineWidth = 3.6;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#fff';
        ctx.stroke(new Path2D(CROSS));
        ctx.restore();
    });
    label(tilesLine(tiles),540,1238,66,960);
    if (school?.name) {
        ctx.font = '61px QuizJua, sans-serif';
        const size = Math.max(40,Math.min(61,61*800/ctx.measureText(school.name).width));
        ctx.font = size + 'px QuizJua, sans-serif';
        const width = Math.min(800,ctx.measureText(school.name).width);
        const x = (1080-144-width)/2;
        badge(ctx,school.name,logo,x,1350,116);
        label(school.name,x+144,1410,size,width,'left');
    }
    label('validapp.lol',540,school?.name ? 1602 : 1414,58,800);
    const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
    if (!blob) throw Error('Image unavailable');
    return new File([blob],'smartest-school.png',{type:'image/png'});
}
