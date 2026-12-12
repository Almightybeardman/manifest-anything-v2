// Starter content. Everything here is editable in the app once seeded.
export const AREAS = [
  { id: 'self', label: 'Self-belief', icon: '🔥' },
  { id: 'wealth', label: 'Money & career', icon: '💰' },
  { id: 'health', label: 'Health & energy', icon: '💪' },
  { id: 'love', label: 'Love & relationships', icon: '❤️' },
  { id: 'calm', label: 'Peace & calm', icon: '🌊' },
  { id: 'growth', label: 'Growth & purpose', icon: '🌱' },
];
export const areaOf = id => AREAS.find(a => a.id === id) || AREAS[0];

export const STARTER_AFFIRMATIONS = [
  ['self', 'I am becoming the person who makes this happen.'],
  ['self', 'I keep the promises I make to myself.'],
  ['self', 'I have handled hard things before and I can handle this.'],
  ['self', 'I choose to act like the person I intend to be today.'],
  ['self', 'My effort compounds, even on days I cannot see it.'],
  ['wealth', 'I am learning to create and keep more money.'],
  ['wealth', 'I notice opportunities and I move on them.'],
  ['wealth', 'My skills are valuable and getting more valuable.'],
  ['wealth', 'I am worthy of being paid well for great work.'],
  ['health', 'I treat my body like it belongs to someone I love.'],
  ['health', 'Every healthy choice today is a vote for my future self.'],
  ['health', 'My energy grows when I move, rest, and eat well.'],
  ['love', 'I am open to giving and receiving real love.'],
  ['love', 'I attract people who respect and value me.'],
  ['love', 'I show up as the partner and friend I want to have.'],
  ['calm', 'I can slow my breath and choose my next step.'],
  ['calm', 'I release what I cannot control and act on what I can.'],
  ['calm', 'I am safe in this moment.'],
  ['growth', 'I am open to things working out better than I planned.'],
  ['growth', 'What I want is also moving toward me as I move toward it.'],
  ['growth', 'I trust the process and I do my part every day.'],
];

export const GRATITUDE_PROMPTS = [
  'Something small that went right today',
  'A person who made your life better, and how',
  'Something you have now that you once wished for',
  'A challenge that taught you something',
  'Something about your body or health you appreciate',
  'A moment today you would happily relive',
  'A sign of progress toward something you want',
];

export const SCRIPT_PROMPTS = [
  'It is one year from today and it happened. Describe an ordinary morning in that life.',
  'Write a thank-you note from your future self to you today. What did you do that made the difference?',
  'Describe the moment you realised it had come true. Where are you, who is there, what do you feel?',
  'Write a diary entry dated the day your wish is fulfilled.',
  'Describe the single scene that would prove it happened. Use all five senses.',
];

export const BPS_PROMPT = 'Imagine your life in the future where everything has gone as well as it possibly could. You worked hard and achieved your goals. Write about what that life looks like, in detail.';

// Guided sessions. Each step: [seconds, text]
export const SESSIONS = [
  {
    id: 'breath', title: 'Coherent breathing reset', icon: '🌬️', mins: 3,
    blurb: 'Slow breathing at about six breaths a minute to settle your body before any other practice.',
    why: 'Slow paced breathing raises heart-rate variability and lowers stress arousal, which makes focus and imagery easier.',
    breathe: true,
    steps: [[20, 'Sit comfortably. Let your shoulders drop.'], [140, 'Breathe in as the circle grows. Breathe out as it shrinks.'], [20, 'Let your breath return to normal. Notice how you feel.']],
  },
  {
    id: 'contrast', title: 'Wish, outcome, obstacle, plan', icon: '🧭', mins: 6,
    blurb: 'The WOOP sequence as a guided visualisation. The most strongly evidenced exercise in this app.',
    why: 'Mental contrasting with implementation intentions has a positive effect on goal attainment across 20+ controlled studies. Picturing the outcome and then the obstacle turns fantasy into commitment.',
    usesIntention: true,
    steps: [
      [25, 'Close your eyes. Take three slow breaths.'],
      [45, 'WISH. Bring to mind {wish}. Challenging, but possible for you.'],
      [90, 'OUTCOME. Imagine the very best result of this coming true. {outcome} Let yourself feel it fully.'],
      [90, 'OBSTACLE. Now find what inside you holds you back. {obstacle} Imagine it happening as vividly as the outcome.'],
      [70, 'PLAN. See yourself meeting that obstacle and responding. {plan} Rehearse it happening.'],
      [30, 'Repeat your if-then plan to yourself three times. Then open your eyes.'],
    ],
  },
  {
    id: 'process', title: 'Process rehearsal', icon: '🎬', mins: 5,
    blurb: 'Mentally rehearse the actions you will take today, the way athletes rehearse a routine.',
    why: 'Students who visualised the process of studying started earlier, studied longer and scored higher than those who only visualised the good grade (Pham & Taylor, 1999).',
    usesIntention: true,
    steps: [
      [25, 'Close your eyes. Breathe slowly.'],
      [40, 'Bring to mind {wish}.'],
      [60, 'Pick the one action today that moves it forward. See where you will be and what time it is.'],
      [80, 'Watch yourself begin. First person, through your own eyes. See your hands, hear the sounds, feel the effort.'],
      [60, 'Imagine a moment where you want to stop. See yourself take one more step anyway.'],
      [35, 'See yourself finishing. Feel the quiet satisfaction. Open your eyes and go start.'],
    ],
  },
  {
    id: 'scene', title: 'Living in the end', icon: '🌅', mins: 5,
    blurb: 'A short, vivid scene that implies your wish is already fulfilled. A classic manifestation practice.',
    why: 'Vivid first-person imagery engages many of the same brain systems as real experience and lifts mood and expectation. Pair it with a concrete action today so the good feeling fuels effort instead of replacing it.',
    usesIntention: true,
    steps: [
      [30, 'Close your eyes and relax your body from head to toes.'],
      [40, 'Choose one short scene that could only happen after {wish} has come true.'],
      [70, 'Step inside the scene. See it through your own eyes. What is around you?'],
      [70, 'Add sound and touch. Who speaks to you? What do they say? What are you holding?'],
      [60, 'Feel the feeling of it being done. Relief, pride, gratitude. Let it fill your chest.'],
      [30, 'Loop the scene once more, then let it go. Open your eyes and name one action you will take today.'],
    ],
  },
  {
    id: 'bps', title: 'Best possible self', icon: '✨', mins: 5,
    blurb: 'Picture your future self after everything has gone as well as it possibly could.',
    why: 'Best Possible Self exercises reliably raise optimism and positive mood in meta-analyses of dozens of experiments.',
    steps: [
      [25, 'Close your eyes. Breathe slowly.'],
      [60, 'Picture yourself a few years from now. Everything has gone as well as it could. You worked hard and it paid off.'],
      [60, 'See your work and money in that life. What does a normal day look like?'],
      [60, 'See your health and your body. How do you move, how do you feel waking up?'],
      [60, 'See the people around you. Who is close to you? How do you treat each other?'],
      [35, 'Ask that future self: what is the one thing I should do today? Open your eyes and write it down.'],
    ],
  },
];

export const DEFAULT_RITUAL = {
  morning: [
    { id: 'affirm', label: 'Affirmation practice', mins: 2, route: '#/affirm' },
    { id: 'visualize', label: 'Visualisation session', mins: 5, route: '#/visualize' },
    { id: 'vision', label: 'Vision board focus', mins: 1, route: '#/vision' },
  ],
  evening: [
    { id: 'gratitude', label: 'Gratitude journal', mins: 3, route: '#/journal/gratitude' },
    { id: 'script', label: 'Scripting', mins: 5, route: '#/journal/script' },
    { id: 'win', label: 'Log evidence or a win', mins: 1, route: '#/journal/win' },
  ],
};

export const QUOTES = [
  'You do not rise to the level of your goals. You fall to the level of your systems.',
  'Assume the feeling, then take the step.',
  'What you rehearse, you become.',
  'Wish it, see it, name the obstacle, plan for it.',
  'Small actions, repeated, are how the future arrives.',
  'Gratitude turns what you have into evidence that more is possible.',
];
