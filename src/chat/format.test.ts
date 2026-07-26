import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { enforceNarrationLayout, formatReply } from './format.js';

describe('narration layout', () => {
  it('breaks a run-on reply into separated beats and dialogue', () => {
    const runOn =
      '*I grinned, feeling like we were starting fresh, as I waved my hand* "Hey again, Nate!" *I said, my eyes sparkling* "So, what\'s on your mind?"';

    assert.equal(
      enforceNarrationLayout(runOn),
      '*I grinned, feeling like we were starting fresh, as I waved my hand*\n\n' +
        '"Hey again, Nate!"\n\n' +
        '*I said, my eyes sparkling*\n\n' +
        '"So, what\'s on your mind?"',
    );
  });

  it('leaves already-formatted text alone', () => {
    const good = '*She looks up.*\n\n"Hello."\n\n*A smile.*';
    assert.equal(enforceNarrationLayout(good), good);
  });

  it('handles dialogue before the first beat', () => {
    assert.equal(
      enforceNarrationLayout('"Wait." *He turns.*'),
      '"Wait."\n\n*He turns.*',
    );
  });

  it('returns prose without beats untouched', () => {
    const plain = 'Just talking, no asterisks here at all.';
    assert.equal(enforceNarrationLayout(plain), plain);
  });

  it('does not let an unmatched asterisk swallow the reply', () => {
    const broken = '*She looks up "Hello." and keeps going';
    assert.equal(enforceNarrationLayout(broken), broken);
  });

  it('ignores asterisks spanning a newline', () => {
    const text = '*She looks\nup* "Hi."';
    assert.equal(enforceNarrationLayout(text), text.trim());
  });

  it('collapses stray whitespace between segments', () => {
    assert.equal(
      enforceNarrationLayout('*A beat.*    \n   "Speech."'),
      '*A beat.*\n\n"Speech."',
    );
  });

  it('only reformats the italics style', () => {
    const runOn = '*A beat* "Speech."';

    assert.equal(formatReply(runOn, 'italics'), '*A beat*\n\n"Speech."');
    assert.equal(formatReply(runOn, 'plain'), runOn);
  });
});
