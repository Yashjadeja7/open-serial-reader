// Help: the questions people really have (where are my things, how do I move, who gets the money), each
// answered in a few plain sentences, for this copy of the app and this reader.

import { h, contactLink, externalLink } from './dom.js';
import { state, link } from './app.js';
import { signedIn, accountService } from './views-account.js';
import { savedWords } from './views-saved.js';
import { thisDevice } from './device.js';
import { notificationsAvailable } from './alerts.js';
import { rightsContact } from './novel.js';
import { writingDesk } from './preview.js';

const SOURCE = 'https://github.com/Yashjadeja7/open-serial-reader/issues';

export function helpPage() {
  const page = (section, words) => h('a', { href: link('settings', { s: section }) }, words);
  const p = (...words) => h('p', {}, ...words);
  const ask = (question, ...answer) => h('details', { class: 'fold' }, h('summary', {}, question), answer);
  const service = accountService();
  const contact = state.config && rightsContact(state.config.contact);
  const desk = writingDesk(state.config);
  return [
    h(
      'div',
      { class: 'help' },
      ask(
        'Where are my things saved?',
        p(h('strong', {}, savedWords())),
        signedIn()
          ? p('Your stories, places, highlights and shelves are in your account and on this device. Clubs you run and your settings are only here; a ', page('backup', 'backup file'), ' keeps those too.')
          : p(`Everything is kept in this browser on ${thisDevice()}. If it’s lost, or the browser’s data is cleared, your reading goes too. `, service ? ['A ', page('account', 'free account'), ' or a ', page('backup', 'backup file'), ' keeps it safe.'] : ['A ', page('backup', 'backup file'), ' keeps it safe.']),
      ),
      ask(
        'How do I move to another phone or computer?',
        service || signedIn() ? p('Sign in to ', page('account', 'your account'), ' on both. Your stories and places follow you.') : null,
        p(service ? 'Or without an account: ' : '', page('backup', 'save a backup'), ' here, open Serial Reader on the other one, and add the file there.'),
      ),
      ask(
        'How do I know when a new chapter is out?',
        p('Follow the story. New chapters show at the top of your Library.'),
        notificationsAvailable() ? p('For a message on your screen, turn on ', page('alerts', 'new chapter alerts'), '.') : null,
      ),
      ask('Can I read without internet?', p('Yes: chapters you opened, and the one after the one you’re reading. For a whole story, open it, tap ••• and “Keep a copy”.')),
      ask(
        'What does it cost, and who gets the money?',
        p('The app is free. Some authors sell early chapters. You pay them on their own website, not here, and what you bought opens in this app.'),
        p('To stop paying, open the story: “Manage or cancel” is next to your support, if the author’s site offers it. Otherwise write to the author.'),
      ),
      ask('Where do the stories come from?', p('From their authors’ own websites. Discover shows public lists of them, and you can open any other story with its link.')),
      ask('A story is stolen, wrong or harmful. What can I do?', p('Open the story, tap ••• and “Report this story”. You’ll see who gets your report, and what they can do.')),
      desk ? ask('How do I publish my own story?', p(externalLink(desk, 'Write it on the Writing desk'), '. You can see it here, exactly as readers will, before anyone else does.')) : null,
      contact
        ? ask('Something else?', p(contactLink(contact, 'Write to the people who run this app'), '.'))
        : ask('Something in the app is broken', p(externalLink(SOURCE, 'Tell the people who make it'), '. You need a free account there. Say what you did, and what happened.')),
    ),
  ];
}
