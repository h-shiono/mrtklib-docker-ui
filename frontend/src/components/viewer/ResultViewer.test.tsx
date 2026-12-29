import { screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderWithMantine } from '../../test/render';
import { ResultViewer } from './ResultViewer';

const respond = (status: number, detail: string) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail }), { status })));

afterEach(() => vi.unstubAllGlobals());

const view = (missingText?: string) => renderWithMantine(
  <ResultViewer filePath="/workspace/output.pos" maxHeight={300} views={['2d']} missingText={missingText} />,
);

it('takes a missing file for no output yet while no run has ended (#204)', async () => {
  respond(404, 'File not found');
  view('No output yet. Press Execute.');
  expect(await screen.findByText('No output yet. Press Execute.')).toBeInTheDocument();
  expect(screen.queryByText('File not found')).toBeNull();
});

it('reports a missing file after a run', async () => {
  respond(404, 'File not found');
  view();
  expect(await screen.findByText('File not found')).toBeInTheDocument();
});

it('reports any other failure at any time', async () => {
  respond(403, 'Access denied');
  view('No output yet. Press Execute.');
  expect(await screen.findByText('Access denied')).toBeInTheDocument();
});
