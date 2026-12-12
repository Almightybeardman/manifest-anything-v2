import { h, pageHeader } from '../ui.js';

const ITEMS = [
  ['🧭', 'WOOP and if-then plans', 'Strong', 'ok', 'Wish, Outcome, Obstacle, Plan. A 2021 meta-analysis of 21 studies and 15,000+ people found it improves goal attainment. Fantasising about the wish alone lowers energy and effort; adding the obstacle and a plan is what makes it work.', 'Intentions, and the WOOP guided session', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8149892/'],
  ['🎬', 'Visualisation', 'Good, if you picture the doing', 'ok', 'Students who mentally rehearsed the process of studying began earlier, studied more and scored higher than students who pictured getting the grade. Outcome imagery lifts mood, so use it, then rehearse the actions.', 'Visualise: process rehearsal, living in the end', 'https://journals.sagepub.com/doi/10.1177/0146167299025002010'],
  ['🙏', 'Gratitude journaling', 'Good', 'ok', 'Counting blessings raised well-being and optimism compared with listing hassles or neutral events (Emmons & McCullough, 2003). Later meta-analyses find small but reliable gains.', 'Journal: gratitude', 'https://emmons.faculty.ucdavis.edu/gratitude'],
  ['✨', 'Best possible self', 'Good', 'ok', 'Writing about or imagining your ideal future raises optimism and positive mood across dozens of experiments.', 'Journal and Visualise', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10104980/'],
  ['✅', 'Habits and tracking', 'Good', 'ok', 'Automaticity took a median 66 days to form (range 18 to 254), and one missed day did not matter. Monitoring progress is itself one of the most reliable ways to boost follow-through.', 'Habits, Insights', 'https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit'],
  ['💬', 'Affirmations', 'Mixed: wording matters', 'gold', 'Affirming your core values buffers stress and supports change. But repeating grand positive statements you do not believe made people with low self-esteem feel worse (Wood et al., 2009). Use believable, bridge-style wording.', 'Affirmations', 'https://pubmed.ncbi.nlm.nih.gov/19493324/'],
  ['🖼️', 'Vision boards', 'Mixed', 'gold', 'No direct trials. They keep goals visible, which helps you notice opportunities, but outcome-only imagery can reduce effort. Captions that name the action fix that.', 'Vision board', 'https://www.psy.uni-hamburg.de/arbeitsbereiche/paedagogische-psychologie-und-motivation/personen/oettingen-gabriele/dokumente/kappes-oettingen-2011.pdf'],
  ['🧠', 'Binaural beats', 'Modest', 'gold', 'A meta-analysis of 22 studies found a small-to-medium effect on anxiety, attention and pain perception. Results vary, and headphones are required.', 'Audio studio', 'https://pubmed.ncbi.nlm.nih.gov/30073406/'],
  ['🎵', 'Solfeggio frequencies', 'Tradition, little evidence', '', 'The nine-tone set comes from a 1990s book, not from medicine. Claims of DNA repair, tissue healing or pain relief are unsupported. One small study found 528 Hz music reduced stress markers. Pleasant, steady sound does help you relax, so use them to set a state.', 'Audio studio', 'https://science.howstuffworks.com/science-vs-myth/unexplained-phenomena/solfeggio-frequencies.htm'],
  ['🎧', 'Subliminal audio', 'Placebo-level', '', 'In a double-blind test, tapes labelled "memory" or "self-esteem" were secretly swapped. People improved in whatever they believed they were hearing, and the hidden messages added nothing (Greenwald et al., 1991). Expectation is real and useful, so the app lets you choose how audible your voice is.', 'Audio studio', 'https://journals.sagepub.com/doi/abs/10.1111/j.1467-9280.1991.tb00112.x'],
  ['🔁', '3-6-9 and 55x5 writing', 'Tradition', '', 'No research on the numbers themselves. Useful as a focusing ritual that keeps one intention in mind each day.', 'Journal: 3-6-9 writing', null],
];

export async function render(root) {
  root.append(
    pageHeader('Research', 'What the evidence says about each practice in this app.'),
    h('div.card.glow', h('h2', 'The short version'), h('p', 'Nothing in the research shows that thoughts alone change the outside world. What it does show is that the right mental practices change you: your focus, mood, confidence and persistence. And those change what you notice, attempt and stick with.'),
      h('p', h('b', 'The formula this app is built on: '), 'get clear on the wish, feel the outcome, name the inner obstacle, plan for it, rehearse the action, then act daily and track the evidence.')),
    h('div.research', ITEMS.map(([ic, title, verdict, cls, text, where, url]) => h('div.card',
      h('div.row.between', h('h3', `${ic} ${title}`), h('span.tag' + (cls ? '.' + cls : ''), verdict)),
      h('p', text), h('p.small', 'In the app: ' + where, url ? [' · ', h('a', { href: url, target: '_blank', rel: 'noopener' }, 'Source')] : null)))),
    h('p.small', 'This app supports personal growth. It is not medical or mental health treatment. If you are struggling, please talk to a professional.'),
  );
}
