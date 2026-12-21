import { initPageChrome, makeElement } from './common.js';

const list = document.querySelector('#help-list');
const errorMessage = document.querySelector('#help-error');

function renderHelp(entries) {
  list.replaceChildren();
  for (const entry of entries) {
    const article = makeElement('article', 'help-entry');
    article.setAttribute('data-testid', 'help-entry');
    if (entry.id) article.id = `help-${entry.id}`;
    const question = makeElement('h2', 'help-question', entry.question);
    const answer = makeElement('p', 'help-answer', entry.answer);
    article.append(question, answer);
    list.append(article);
  }
}

async function loadHelp() {
  try {
    const response = await fetch('./help.json');
    if (!response.ok) throw new Error('Help request failed');
    const entries = await response.json();
    if (!Array.isArray(entries)) throw new Error('Help data is not a list');
    renderHelp(entries);
  } catch (error) {
    if (errorMessage) errorMessage.hidden = false;
  }
}

initPageChrome();
loadHelp();
