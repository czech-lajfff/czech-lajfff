import { describe, expect, it, vi } from 'vitest';
import { lateStart, type SessionState } from '../../src/core/lateStart';

/** import, který doběhne až na pokyn zkoušky */
function slow() {
  let finish!: (module: string) => void, fail!: (error: unknown) => void;
  const load = new Promise<string>((resolve, reject) => { finish = resolve; fail = reject; });
  return { load, finish, fail };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

function start(state: SessionState) {
  const session = { state }, build = vi.fn(), failed = vi.fn(), module = slow();
  const late = lateStart(module.load, () => session.state, build, failed);
  return { session, build, failed, module, late };
}

describe('odložený start po pomalém importu', () => {
  it('v běžící relaci postaví hned a Pokračovat už nic nepřidá', async () => {
    const { build, module, late } = start('running');
    module.finish('pták');
    await settle();
    late.resume();
    expect(build.mock.calls).toEqual([['pták']]);
  });

  it('pod úvodní nabídkou počká na Pokračovat', async () => {
    const { session, build, module, late } = start('away');
    module.finish('pták');
    await settle();
    late.resume();
    expect(build).not.toHaveBeenCalled();
    session.state = 'running';
    late.resume();
    late.resume();
    expect(build.mock.calls).toEqual([['pták']]);
  });

  it('po pádu nepostaví nic, ani když pád přijde během čekání pod nabídkou', async () => {
    const crashed = start('dead');
    crashed.module.finish('pták');
    await settle();
    crashed.session.state = 'running';
    crashed.late.resume();
    expect(crashed.build).not.toHaveBeenCalled();

    const later = start('away');
    later.module.finish('pták');
    await settle();
    later.session.state = 'dead';
    later.late.resume();
    later.session.state = 'running';
    later.late.resume();
    expect(later.build).not.toHaveBeenCalled();
  });

  it('nepovedený import ohlásí, po pádu ne', async () => {
    const alive = start('running'), dead = start('dead');
    alive.module.fail(new Error('síť'));
    dead.module.fail(new Error('síť'));
    await settle();
    expect(alive.failed).toHaveBeenCalledOnce();
    expect(dead.failed).not.toHaveBeenCalled();
  });
});
