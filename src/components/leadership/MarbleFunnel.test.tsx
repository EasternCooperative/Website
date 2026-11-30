// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { cleanup, render, settle } from '../../__tests__/react';
import Matter from 'matter-js';
import MarbleFunnel from './MarbleFunnel';
import type { MarbleRow } from './marbles';

const people: MarbleRow[] = [
  {
    person_id: 1,
    name: 'Person A',
    stage: 'supporter',
    serving_now: 0,
    staff_led: 0,
    on_board_now: 0,
    last_active_year: 2026,
    do_not_contact: 0,
  },
  {
    person_id: 2,
    name: 'Person B',
    stage: 'attendee',
    serving_now: 0,
    staff_led: 0,
    on_board_now: 0,
    last_active_year: 2020,
    do_not_contact: 0,
  },
  {
    person_id: 3,
    name: 'Person C',
    stage: 'class',
    serving_now: 0,
    staff_led: 0,
    on_board_now: 0,
    last_active_year: 2026,
    do_not_contact: 1,
  },
  {
    person_id: 4,
    name: 'Person D',
    stage: 'activity',
    serving_now: 1,
    staff_led: 0,
    on_board_now: 0,
    last_active_year: 2026,
    do_not_contact: 0,
  },
];

// jsdom has no canvas: give it a drawing context that accepts everything.
const ctx = new Proxy(
  {},
  { get: (_, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true }
);
const reduce = (on: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches: on, addEventListener() {}, removeEventListener() {} }));

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 640,
    height: 920,
  } as DOMRect);
});
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pointer = (el: Element, type: string, x: number, y: number) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
  });

describe('MarbleFunnel', () => {
  it('describes the funnel in words for a screen reader, and keys the colors', async () => {
    reduce(true);
    const { container } = await render(
      <MarbleFunnel people={people} thisYear={2026} selectedId={null} onSelect={() => {}} onPickLane={() => {}} />
    );
    await settle();
    const img = container.querySelector('canvas[role="img"]') as HTMLCanvasElement;
    expect(img.getAttribute('aria-label')).toContain('1 supporters, 1 attendees, 0 volunteers');
    expect(img.getAttribute('aria-label')).toContain('Service branch: 0 event staff, 1 serving now');
    expect(container.textContent).toContain('Teaching');
    expect(container.textContent).toContain('Ring: serving or event staff, and has also led');
  });

  it('names a marble on hover, opens it on click, and jumps to a lane when a chamber is clicked', async () => {
    reduce(true);
    const onSelect = vi.fn();
    const onPickLane = vi.fn();
    const { container } = await render(
      <MarbleFunnel people={people} thisYear={2026} selectedId={2} onSelect={onSelect} onPickLane={onPickLane} />
    );
    await settle(6);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    // Settled marbles rest on their gates: the supporter, on the top gate.
    let found: number | null = null;
    for (let y = 120; y < 230 && found === null; y += 3) {
      for (let x = 100; x < 540 && found === null; x += 4) {
        await pointer(canvas, 'pointermove', x, y);
        if (container.textContent?.includes('Person A')) {
          found = x;
          await pointer(canvas, 'click', x, y);
        }
      }
    }
    expect(found).not.toBeNull();
    expect(container.textContent).toContain('Last active in 2026'); // the hover card
    expect(container.textContent).toContain('Supporter');
    expect(onSelect).toHaveBeenCalledWith(1);
    await pointer(canvas, 'pointerout', 0, 0);
    expect(container.textContent).toContain('Hover or tap a marble');
    expect(container.textContent).not.toContain('Last active in 2026'); // the card left with the pointer
    await pointer(canvas, 'click', 10, 600); // a chamber with no marble under the pointer: nothing
    await pointer(canvas, 'click', 100, 770); // the Leads an activity chamber
    expect(onPickLane).toHaveBeenCalledWith('activity');
  });

  it('animates when motion is allowed, and stops when it is unmounted', async () => {
    reduce(false);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    await render(
      <MarbleFunnel people={people} thisYear={2026} selectedId={null} onSelect={() => {}} onPickLane={() => {}} />
    );
    await settle(6);
    await cleanup();
    expect(cancel).toHaveBeenCalled();
  });

  it('does nothing without a canvas context', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { container } = await render(
      <MarbleFunnel people={[]} thisYear={2026} selectedId={null} onSelect={() => {}} onPickLane={() => {}} />
    );
    expect(container.querySelector('canvas')).not.toBeNull();
  });

  it('draws in dark mode, redraws on resize and theme change, and rings the selected marble', async () => {
    reduce(true);
    document.documentElement.classList.add('dark');
    const { container } = await render(
      <MarbleFunnel people={people} thisYear={2026} selectedId={4} onSelect={() => {}} onPickLane={() => {}} />
    );
    await settle(6);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
      document.documentElement.classList.remove('dark');
    });
    await settle();
    for (let y = 640; y < 900; y += 6) await pointer(canvas, 'pointermove', 450, y); // hovers over the empty service side
    expect(container.querySelector('canvas')).not.toBeNull();
  });

  it('draws nothing while the canvas has no width', async () => {
    reduce(true);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(0);
    const { container } = await render(
      <MarbleFunnel people={people} thisYear={2026} selectedId={null} onSelect={() => {}} onPickLane={() => {}} />
    );
    await settle(6);
    expect(container.querySelector('canvas')).not.toBeNull();
  });

  it('ignores a click before the physics has loaded, and a load that finishes after unmount', async () => {
    reduce(true);
    const onPickLane = vi.fn();
    const { container } = await render(
      <MarbleFunnel people={people} thisYear={2026} selectedId={null} onSelect={() => {}} onPickLane={onPickLane} />
    );
    await pointer(container.querySelector('canvas') as HTMLCanvasElement, 'click', 100, 100); // before settle
    expect(onPickLane).toHaveBeenCalledWith('supporter');
    await cleanup(); // unmounted before the import resolved
    await settle();
  });

  it('pours, steers, and comes to rest frame by frame', async () => {
    reduce(false);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...people[i % 4],
      person_id: i + 1,
    }));
    await render(
      <MarbleFunnel people={many} thisYear={2026} selectedId={null} onSelect={() => {}} onPickLane={() => {}} />
    );
    await settle(6);
    await act(async () => {
      for (let n = 0; n < 3000 && frames.length; n++) frames.shift()!(0);
    });
    expect(frames.length).toBe(0); // it stopped asking for frames once everything was asleep
  });

  it('sorts every marble into its own channel, and none is left on the wrong side or falls out', async () => {
    reduce(true);
    const stages = ['supporter', 'attendee', 'volunteer', 'activity', 'class', 'class'] as const;
    const crowd = Array.from({ length: 90 }, (_, i) => ({
      ...people[0],
      person_id: i + 1,
      stage: stages[i % 6],
      serving_now: i % 5 === 0 ? 1 : 0,
    }));
    const made: Matter.Body[] = [];
    const add = Matter.Composite.add;
    vi.spyOn(Matter.Composite, 'add').mockImplementation(((c: Matter.Composite, b: Matter.Body | Matter.Body[]) => {
      for (const body of ([] as Matter.Body[]).concat(b)) if (body.circleRadius) made.push(body);
      return add(c, b as Matter.Body);
    }) as never);
    await render(
      <MarbleFunnel people={crowd} thisYear={2026} selectedId={null} onSelect={() => {}} onPickLane={() => {}} />
    );
    await settle(10);
    expect(made.length).toBe(90);
    for (const { collisionFilter, position } of made) {
      const chamber = Math.log2((collisionFilter.category as number) / 512);
      const { x, y } = position;
      if (chamber >= 5)
        expect(x > 326 && y > 720 && y < 940).toBe(true); // event staff and serving: right
      else if (chamber >= 3)
        expect(x < 314 && y > 720 && y < 940).toBe(true); // teaching: left
      else expect(y).toBeLessThan(600); // the trunk
    }
  }, 30000);

  it('puts a marble that left the funnel back, and shows its card below it near the top', async () => {
    reduce(false);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const made: Matter.Body[] = [];
    const add = Matter.Composite.add;
    vi.spyOn(Matter.Composite, 'add').mockImplementation(((c: Matter.Composite, b: Matter.Body | Matter.Body[]) => {
      for (const body of ([] as Matter.Body[]).concat(b)) if (body.circleRadius) made.push(body);
      return add(c, b as Matter.Body);
    }) as never);
    const { container } = await render(
      <MarbleFunnel people={people} thisYear={2026} selectedId={null} onSelect={() => {}} onPickLane={() => {}} />
    );
    await settle(6);
    await act(async () => {
      for (let n = 0; n < 3 && frames.length; n++) frames.shift()!(0);
    });
    // Just poured: still high in the funnel, so the card hangs below the marble.
    const { x, y } = made[0].position;
    await pointer(container.querySelector('canvas') as HTMLCanvasElement, 'pointermove', x, y);
    const card = container.querySelector('div.pointer-events-none') as HTMLElement;
    expect(card.style.transform).toContain('16px');
    // Knocked out of the world: the next frame puts it back at the top of its chamber.
    Matter.Body.setPosition(made[0], { x: 5000, y: 90000 });
    await act(async () => {
      frames.shift()!(0);
    });
    expect(made[0].position.y).toBeLessThan(1000); // back inside, at the top of its own chamber
    expect(made[0].position.x).toBeLessThan(640);
  });
});
