// Where the live game is stored.
//
// firebaseUrl: your Firebase Realtime Database address, for example
//   'https://follow-the-star-1234-default-rtdb.firebaseio.com'
// Leave it empty for demo mode: everything stays in one browser, which is fine for
// trying the TV, MC and player screens in separate tabs on one computer.
//
// gameId: change it to start a brand-new game with nobody registered (for example each year).
// The game lives at games/<gameId> in the database.
//
// gameHosts: who runs a Minute to Win It game. The MC console has a button row for each, to put
// "<name>'s game starts in 5:00" on the TV and phones (the hunt keeps going).
window.FOR_UNTO_US_CONFIG = {
  firebaseUrl: 'https://christmas-party-66352-default-rtdb.firebaseio.com',
  gameId: 'for-unto-us-2026',
  gameHosts: ['Ryan', 'Adam', 'Brent', 'Mom'],
  // openingVideo: the video that opens the party, played full screen from the TV's home screen (its button, or the
  // O key). Either a file in for-unto-us/media (for example 'media/opening.mp4') or a YouTube link. Empty, or a file
  // that isn't there yet: the TV shows a placeholder where the video will go.
  openingVideo: 'https://www.youtube.com/watch?v=fBB39PFaQXU',
  // The evening's plan, shown in the MC console. Times are the plan (24-hour clock). The one marked start: true is the
  // moment the MC presses Start the hunt: press Start at 4:06 instead of 4:05 and every time moves 1 minute later.
  // lead: who leads a Minute to Win It game (its row gets a button that counts down to it on the TV and phones).
  schedule: [
    { at: '15:45', end: '16:05', what: 'Gathering activity' },
    { at: '16:05', end: '16:20', what: 'Introduce the theme', start: true },
    { at: '16:20', end: '16:35', what: 'Riddle clues 1 and 2' },
    { at: '16:35', end: '16:50', what: 'Thread Cheerios on a string', lead: 'Ryan' },
    { at: '17:00', end: '17:15', what: 'Riddle clues 3 and 4' },
    { at: '17:15', end: '17:25', what: 'Rock Paper Scissors', lead: 'Adam' },
    { at: '17:25', end: '17:45', what: 'Refreshments' },
    { at: '17:45', end: '18:00', what: 'Riddle clues 5 and 6' },
    { at: '18:00', end: '18:10', what: 'Bottle flipping', lead: 'Brent' },
    { at: '18:10', end: '18:25', what: 'Riddle clues 7, 8 and 9' },
    { at: '18:25', end: '18:35', what: 'Chair counting game', lead: 'Mom' },
    { at: '18:35', end: '18:55', what: 'Christmas caroling (Bob and Linda)' },
  ],
};
