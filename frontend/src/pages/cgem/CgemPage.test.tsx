/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import CgemPage from './CgemPage';
import { evaluate, initial, isAdvanced, parseTrace } from './replay';
import { samplesCSV } from './channels';

vi.mock('echarts-for-react', () => ({ default: () => <div>Model plot</div> }));

test('dynamic mode compares on the selected trace in the browser, measured mode requires telemetry', () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  render(<MemoryRouter><CgemPage /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'dynamic' } });
  expect(screen.getByText('Export CSV')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Maneuver'), {target:{value:'flight/loop'}});
  expect(screen.getByText(/Default solo simulation/)).toBeInTheDocument();
  expect(screen.getAllByText('FAA proxy').length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'measured' } });
  expect(screen.getByRole('alert')).toHaveTextContent(/measured heart_map/);
  expect(screen.getByText('Export JSON')).toBeDisabled();
  expect(network).not.toHaveBeenCalled();
});

test('paired telemetry is retained on the original clock in JSON and CSV', () => {
  const signal = (v:number) => JSON.stringify({heart_map_mmhg:{time_s:[0,1],values:[90,v],max_gap_s:1}});
  const result = evaluate({...initial,model:'measured',maneuver:'trace',trace:'0,1\n1,3',telemetry:signal(85),paired:signal(120)});
  if (!result.run || !isAdvanced(result.run)) throw Error(result.error);
  expect(result.run.samples.at(-1)?.hlap_mmHg).toBe(85);
  expect(result.overlays.at(-1)?.run.samples.at(-1)?.hlap_mmHg).toBe(120);
  expect(samplesCSV(result.run,result.overlays)).toContain('Paired MAP,1000,3,120,');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('Catalog replay works without a server and preserves nulls', () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  render(<MemoryRouter><CgemPage /></MemoryRouter>);
  expect(screen.getByLabelText('Maneuver').querySelectorAll('optgroup option')).toHaveLength(72);
  fireEvent.click(screen.getAllByRole('button', { name: '6.543' })[0]);
  expect(screen.getByText('6.543 / 9.513 s')).toBeInTheDocument();
  expect(screen.getAllByLabelText('Not observed')).toHaveLength(4);
  fireEvent.change(screen.getByLabelText('Maneuver'), { target: { value: 'trace' } });
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '0,1\n3,' } });
  expect(screen.getByRole('alert')).toHaveTextContent('row 2');
  expect(screen.getByText('Export JSON')).toBeDisabled();
  expect(screen.queryByText('Model plot')).toBeNull();
  expect(network).not.toHaveBeenCalled();
  expect(parseTrace('time_s,gz\r\n0,1\r\n2,-4')).toEqual({ time_s: [0, 2], gz: [1, -4] });
});


test('catalog deep link and comparison use the selected maneuver without a service', async () => {
  render(<MemoryRouter initialEntries={['/replay?id=hammerhead']}><CgemPage /></MemoryRouter>);
  expect(screen.getByLabelText('Maneuver')).toHaveValue('hammerhead');
  fireEvent.click(screen.getByText('Compare six subjects'));
  expect(screen.getByText(/Six standard subjects/)).toHaveTextContent('hammerhead');
  fireEvent.click(screen.getByText('Run comparison'));
  expect(await screen.findByText('Export comparisons')).toBeEnabled();
  expect(screen.getAllByRole('row')).toHaveLength(7);
});

test('a custom submission carries the exact load, pilot and effort into dynamic comparison', () => {
  const flight = { trace:'0,1\n1,-1\n2,3', subject:3, effort:.5, scenario:'push_over',
    version:'extra300l-6dof-1.0', sha256:'1234567890abcdef' };
  render(<MemoryRouter initialEntries={[{pathname:'/replay', state:{ flight }}]}><CgemPage /></MemoryRouter>);
  expect(screen.getByLabelText('Model')).toHaveValue('dynamic');
  expect(screen.getByLabelText('Pilot')).toHaveValue('3');
  expect(screen.getByRole('textbox')).toHaveValue(flight.trace);
  expect(screen.getAllByText('Relaxed').length).toBeGreaterThan(0);
  expect(screen.getByText(/Submitted flight/)).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'0,1\n2,2'}});
  expect(screen.queryByText(/Submitted flight/)).toBeNull();
});

test('all seven browser lessons can be selected and carry independent replay clocks', () => {
  render(<MemoryRouter initialEntries={['/replay?lesson=push_over']}><CgemPage /></MemoryRouter>);
  expect(screen.getByLabelText('Maneuver')).toHaveValue('flight/push_over');
  expect(screen.getAllByRole('option',{name:/Extra 300L/})).toHaveLength(7);
  expect(screen.getByText(/3D cockpit/)).toBeInTheDocument();
  expect(screen.getByText(/15\.270 s/)).toBeInTheDocument();
});
