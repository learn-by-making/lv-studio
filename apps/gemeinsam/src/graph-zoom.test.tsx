// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { clampZoom, planeScale, useGraphZoom, wasPanned, ZOOM_MAX, ZOOM_MIN } from './graph-zoom.js';

/** Zoom and pan of the Baukasten graphs. */
function Probe() {
  const plane = useRef<HTMLDivElement>(null);
  useGraphZoom(plane);
  return (
    <div data-testid="box">
      <div data-testid="plane" ref={plane} />
    </div>
  );
}

afterEach(cleanup);

describe('zoom and pan of a graph', () => {
  it('Ctrl + wheel zooms, a plain wheel does not', () => {
    const { getByTestId } = render(<Probe />);
    const plane = getByTestId('plane');
    fireEvent.wheel(getByTestId('box'), { deltaY: -200 });
    expect(plane.getAttribute('data-zoom')).toBe('1');
    fireEvent.wheel(getByTestId('box'), { deltaY: -200, ctrlKey: true });
    expect(Number(plane.getAttribute('data-zoom'))).toBeGreaterThan(1);
    expect(plane.style.transform).toMatch(/^scale\(/);
    fireEvent.wheel(getByTestId('box'), { deltaY: 400, ctrlKey: true });
    expect(Number(plane.getAttribute('data-zoom'))).toBeLessThan(1.4);
  });

  it('keeps the scale between its limits and lets a new level start at the same scale', () => {
    const first = render(<Probe />);
    for (let i = 0; i < 20; i += 1) fireEvent.wheel(first.getByTestId('box'), { deltaY: -400, ctrlKey: true });
    expect(Number(first.getByTestId('plane').getAttribute('data-zoom'))).toBe(ZOOM_MAX);
    first.unmount();
    const second = render(<Probe />);
    expect(Number(second.getByTestId('plane').getAttribute('data-zoom'))).toBe(ZOOM_MAX);
    for (let i = 0; i < 40; i += 1) fireEvent.wheel(second.getByTestId('box'), { deltaY: 400, ctrlKey: true });
    expect(Number(second.getByTestId('plane').getAttribute('data-zoom'))).toBe(ZOOM_MIN);
    expect(clampZoom(9)).toBe(ZOOM_MAX);
  });

  it('moves the view with the middle button, and that release is no click', () => {
    const { getByTestId } = render(<Probe />);
    const box = getByTestId('box');
    box.scrollLeft = 0;
    fireEvent.pointerDown(box, { button: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(box.ownerDocument, { clientX: 60, clientY: 90 });
    fireEvent.pointerUp(box.ownerDocument);
    expect(wasPanned()).toBe(true);
  });

  it('has the scale 1 where nothing is drawn', () => {
    expect(planeScale(null)).toBe(1);
    expect(planeScale(document.createElement('div'))).toBe(1);
  });
});
