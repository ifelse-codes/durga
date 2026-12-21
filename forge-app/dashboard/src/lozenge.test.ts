import { describe, expect, it } from 'vitest';
import { runLozenge, verdictLozenge, workLozenge } from './lozenge.ts';
describe('lozenges', () => {
  it('match Jira workflow colours and always carry words', () => {
    expect(runLozenge('done')).toEqual({ appearance: 'success', text: 'Done' });
    expect(runLozenge('running').appearance).toBe('inprogress');
    expect(runLozenge('blocked').appearance).toBe('moved');
    expect(runLozenge('undone').appearance).toBe('removed');
    expect(workLozenge('rejected').text).toBe('Sent back');
    expect(verdictLozenge('not_proven')).toEqual({ appearance: 'moved', text: 'Not proven' });
  });
});
