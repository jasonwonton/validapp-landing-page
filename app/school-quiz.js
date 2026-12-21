import { mediaImageMarkup } from './media-url.js';
import { mount } from '../quiz/game.js';

export function openQuiz({api, profile, destination}) {
    const dialog = document.createElement('dialog');
    dialog.className = 'sq';
    dialog.setAttribute('aria-label','Smartest School');
    if (!document.querySelector('link[href="/quiz/style.css"]')) {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = '/quiz/style.css';
        document.head.append(css);
    }
    document.body.append(dialog);
    const stop = mount(dialog, {member:true, photo:mediaImageMarkup, destination, profile, request:api.request.bind(api), close:()=>dialog.close()});
    dialog.addEventListener('close',()=>{stop(); dialog.remove();},{once:true});
    dialog.showModal();
    return dialog;
}
