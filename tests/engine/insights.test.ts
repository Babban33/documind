import { appendFileSync } from 'node:fs';
import { expect, onTestFinished, test, vi } from 'vitest';
import { jobs } from '../../src/core/db/schema';
import { Analysis } from '../../src/core/insights/analysis';
import { Comparisons } from '../../src/core/insights/comparisons';
import { FoundValues } from '../../src/core/insights/found-values';
import { Names } from '../../src/core/insights/names';
import { JobQueue } from '../../src/core/jobs/queue';
import type { Model } from '../../src/core/models/models';
import { hasModels, setUpRealLibrary } from './library';

const documents = {
  'lease-lyon.pdf': [
    'Lease agreement between Immobilière Rhône SARL, represented by Claire Dubois, and Kestrel Bikes GmbH.\nThe subject of this lease is the warehouse at 14 Rue Garibaldi in Lyon with an area of 1,250 square metres.',
    'The monthly rent is 8,400 euros plus 950 euros for heating and cleaning. It is due on the third working day of each month. The rent rises by two percent each January.',
    'The lease starts on 1 March 2024 and ends on 28 February 2029. Either party may terminate it with a notice of six months to the end of a quarter.',
    'The tenant pays a deposit of 25,200 euros. The landlord repairs the roof and the outer walls. The tenant is responsible for all repairs inside the building.',
  ],
  'lease-porto.docx': [
    'Rental contract. Landlord: Casa Azul Lda, Avenida da Boavista 301, Porto. Tenant: Kestrel Bikes GmbH. Contact of the tenant: Tom Reed.',
    'The office on the second floor has 310 square metres. The rent is 3,100 euros per month, including heating. It is adjusted every year to the consumer price index.',
    'The contract begins on 1 September 2023 and runs for three years. It can be terminated by the tenant with three months notice.',
    'A deposit of two monthly rents has to be paid before the keys are handed over. The landlord carries out all repairs, except for damage caused by the tenant. Pets are not allowed.',
  ],
  'mietvertrag-bremen.pdf': [
    'Mietvertrag zwischen Hansebau AG und Kestrel Bikes GmbH, vertreten durch Jana Petersen, über eine Werkstatt in Bremen, Am Speicher 7.',
    'Die Miete beträgt 2.200 Euro im Monat zuzüglich 180 Euro Nebenkosten. Die Kaution beträgt 6.600 Euro.',
    'Das Mietverhältnis beginnt am 15. Januar 2025 und ist unbefristet. Die Kündigungsfrist beträgt drei Monate.',
  ],
};

const log = (text: string) => {
  const file = process.env['DOCUMIND_TEST_LOG'];
  if (file) appendFileSync(file, `${text}\n`);
};

test.runIf(hasModels('llm', 'embedding'))(
  'compares contracts and finds names with a real model',
  { timeout: 600_000 },
  async () => {
    const { db, library, provider, search, documentIds } = await setUpRealLibrary(documents, [
      'llm',
      'embedding',
    ]);
    const options = {
      db,
      queue: () => queue,
      runtime: {
        generate: (request: Parameters<typeof provider.generate>[0]) => provider.generate(request),
      },
      chosenModel: () => ({ hash: 'llm', name: 'llm' }) as Model,
    };
    const analysis = new Analysis(options);
    const names = new Names(options);
    const comparisons = new Comparisons({ ...options, library, search });
    const values = new FoundValues(db, library);
    const queue: JobQueue = new JobQueue({
      db,
      handlers: { analyse: analysis.job, names: names.job, compare: comparisons.job },
      laneLimit: () => 1,
      onChange: () => undefined,
      onUnexpectedError: (_job, error) => {
        throw error;
      },
    });
    queue.start();
    onTestFinished(() => queue.stop());
    const settled = async (name: string) => {
      const start = performance.now();
      await vi.waitFor(
        () => {
          const active = db.select().from(jobs).all();
          expect(active.filter(({ status }) => /queued|running/.test(status))).toEqual([]);
        },
        { timeout: 300_000, interval: 200 },
      );
      log(`${name}: ${((performance.now() - start) / 1000).toFixed(1)} s`);
    };
    analysis.update();
    await settled('analysis');

    const idOf = (name: keyof typeof documents) => documentIds[name] ?? 0;
    const compare = async (ids: number[], aspects: string[]) => {
      comparisons.write(ids, aspects);
      await settled('comparison');
      const { comparison, documents: compared } = comparisons.get(ids);
      log(
        `${compared.map(({ name }) => name).join(' | ')}, rejected ${comparison?.rejected ?? ''}`,
      );
      for (const { aspect, findings } of comparison?.rows ?? []) {
        log(`  ${aspect}: ${findings.map((finding) => finding?.text ?? '-').join(' | ')}`);
      }
      return new Map(
        comparison?.rows.map(({ aspect, findings }) => [
          aspect,
          findings.map((f) => f?.text ?? ''),
        ]),
      );
    };

    const all = Object.keys(documents).map((name) => idOf(name as keyof typeof documents));
    const asked = await compare(all, [
      'Monthly rent',
      'Deposit',
      'Notice period',
      'Parking',
      'Pets',
      'Insurance',
      'Start date',
    ]);
    expect(asked.get('Monthly rent')).toEqual([
      expect.stringContaining('8,400'),
      expect.stringContaining('3,100'),
      expect.stringContaining('2.200'),
    ]);
    expect(asked.get('Deposit')).toEqual([
      expect.stringContaining('25,200'),
      expect.stringMatching(/two monthly rents/i),
      expect.stringContaining('6.600'),
    ]);
    expect(asked.get('Notice period')?.[0]).toMatch(/six.months?/i);
    expect(asked.get('Parking')).toEqual(['', '', '']);

    const chosen = await compare(all.slice(0, 2), []);
    const complete = [...chosen.values()].filter((texts) => texts.every(Boolean));
    expect(complete.length).toBeGreaterThan(1);

    for (const id of all) names.find(id);
    await settled('names');
    const found = values.list({}, 0, 200).items;
    const of = (kind: string) =>
      found.filter((item) => item.kind === kind).map(({ value }) => value);
    log(`people ${of('person').join(', ')}`);
    log(`organisations ${of('organisation').join(', ')}`);
    log(`places ${of('place').join(', ')}`);
    expect(of('person')).toEqual(
      expect.arrayContaining(['Claire Dubois', 'Tom Reed', 'Jana Petersen']),
    );
    expect(of('organisation')).toEqual(
      expect.arrayContaining(['Kestrel Bikes GmbH', 'Hansebau AG']),
    );
    expect(of('place')).toEqual(expect.arrayContaining(['Lyon', 'Porto', 'Bremen']));
  },
);
