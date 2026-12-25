// Match the native badge across games, standings and exports, even without a directory logo.
const colors = [
    ['#18453c','#acffdb'], ['#442b8e','#f2dfff'], ['#92203b','#ffe0be'], ['#15337b','#ffda68'],
    ['#153e53','#89f4ff'], ['#632652','#ffbcda'], ['#993317','#ffe891'], ['#214897','#e2faff']
];
export function crest(name) {
    const words = name.normalize().trim().split(/\s+/);
    const key = words.join(' ');
    const letters = words.slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase();
    const index = Array.from(key).reduce((n,c)=>(n*31+c.codePointAt(0))%colors.length,0);
    // "?" is a rival nobody knows yet.
    const [base,trim]=name === '?' ? ['#5b6b6d','#eef4f4'] : colors[index];
    return {base,trim,letters,
        path:'M50 4 L94 14 V47 Q94 79 50 96 Q6 79 6 47 V14 Z',
        star:'M50 63 L53 70 L61 70 L55 75 L57 82 L50 78 L43 82 L45 75 L39 70 L47 70 Z'};
}
