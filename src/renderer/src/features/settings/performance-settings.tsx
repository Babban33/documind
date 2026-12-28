import { useQuery } from '@tanstack/react-query';
import type { Hardware } from '@shared/domain/hardware';
import type { Settings } from '@shared/domain/settings';
import { Field, Select } from '../../components/field';
import { ErrorState, LoadingState } from '../../components/states';
import { request } from '../../lib/api';
import { formatCount, formatMemory, formatNumber, formatSize } from '../../lib/format';

interface PerformanceSettingsProps {
  settings: Settings;
  onChange: (changes: Partial<Settings>) => void;
}

const memoryLimits = [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256];
const contextSizes = [2048, 4096, 8192, 16_384, 32_768];
const idleTimes = [1, 5, 10, 30, 60, 240];
const wordings = [
  [0, 'Precise'],
  [0.2, 'Normal'],
  [0.7, 'Varied'],
] as const;
const gb = 1024 ** 3;

/** Lists the choices, and the current value even if it is not one of them. */
const withCurrent = (choices: number[], current: number) =>
  [...new Set([...choices, ...(current > 0 ? [current] : [])])].sort((a, b) => a - b);

/** Shows what this computer offers, and limits what the local models may use of it. */
export function PerformanceSettings({ settings, onChange }: PerformanceSettingsProps) {
  const {
    data: hardware,
    error,
    refetch,
  } = useQuery({
    queryKey: ['hardware'],
    queryFn: () => request('hardware.get', {}),
  });
  const { data: used } = useQuery({
    queryKey: ['memory'],
    queryFn: () => request('app.memory', {}),
    refetchInterval: 5000,
  });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!hardware) return <LoadingState label="Checking this computer" />;

  const threads = Array.from({ length: hardware.threads }, (_, index) => index + 1);
  const limits = memoryLimits.filter((limit) => limit * gb < hardware.memory.total);
  return (
    <>
      <div className="py-3">
        <h2 className="font-medium">This computer</h2>
        <HardwareFacts hardware={hardware} used={used} />
      </div>
      <Field label="Memory for models" hint="The most memory that all loaded models may use.">
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.modelMemoryLimitGb}
            onChange={(event) => onChange({ modelMemoryLimitGb: Number(event.target.value) })}
          >
            <option value={0}>Automatic</option>
            {withCurrent(limits, settings.modelMemoryLimitGb).map((limit) => (
              <option key={limit} value={limit}>
                {limit} GB
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Processor threads" hint="Fewer threads leave more speed for other work.">
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.cpuThreads}
            onChange={(event) => onChange({ cpuThreads: Number(event.target.value) })}
          >
            <option value={0}>Automatic</option>
            {withCurrent(threads, settings.cpuThreads).map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label="Run models on"
        hint="Automatic chooses what was faster in tests for each type of model. If the graphics processor fails, DocuMind continues on the processor."
      >
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.device}
            onChange={(event) => onChange({ device: event.target.value as Settings['device'] })}
          >
            <option value="auto">Automatic</option>
            <option value="cpu">Processor</option>
            <option value="gpu" disabled={!hardware.gpu}>
              Graphics processor
            </option>
          </Select>
        )}
      </Field>
      <Field
        label="Context size"
        hint="How much text the model can consider at once. A larger context needs more memory. DocuMind uses a smaller one if the memory is not sufficient."
      >
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.contextSize}
            onChange={(event) => onChange({ contextSize: Number(event.target.value) })}
          >
            <option value={0}>Automatic</option>
            {withCurrent(contextSizes, settings.contextSize).map((size) => (
              <option key={size} value={size}>
                {formatNumber(size)} tokens
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label="Keep a model in memory for"
        hint="After this time without use, a model gives its memory back. The next answer then takes longer to start."
      >
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.unloadAfterMinutes}
            onChange={(event) => onChange({ unloadAfterMinutes: Number(event.target.value) })}
          >
            {withCurrent(idleTimes, settings.unloadAfterMinutes).map((minutes) => (
              <option key={minutes} value={minutes}>
                {formatCount(minutes, 'minute')}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label="Wording of answers"
        hint="Precise answers stay closest to the documents. Varied ones use more different words."
      >
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.temperature}
            onChange={(event) => onChange({ temperature: Number(event.target.value) })}
          >
            {wordings.map(([temperature, name]) => (
              <option key={temperature} value={temperature}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label="Read the best results again"
        hint="Needs a reranking model. It puts the most relevant passages first, but each search takes several seconds longer on most computers."
      >
        {(attributes) => (
          <input
            {...attributes}
            type="checkbox"
            className="mt-1 size-4 accent-primary"
            checked={settings.rerankResults}
            onChange={(event) => onChange({ rerankResults: event.target.checked })}
          />
        )}
      </Field>
    </>
  );
}

function HardwareFacts({ hardware, used }: { hardware: Hardware; used: number | undefined }) {
  const { os, processor, threads, memory, gpu, freeDisk } = hardware;
  const facts = [
    ['System', os],
    ['Processor', `${processor}, ${threads} threads`],
    ['Memory', `${formatMemory(memory.free)} of ${formatMemory(memory.total)} free`],
    ...(used === undefined ? [] : [['Used by DocuMind', formatMemory(used)] as const]),
    ['Graphics', gpu ? `${gpu.name}, ${graphicsMemory(gpu)}` : 'None that DocuMind can use'],
    ['Free disk space', formatSize(freeDisk)],
  ];
  return (
    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
      {facts.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-text-muted">{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const graphicsMemory = ({ shared, memory }: NonNullable<Hardware['gpu']>) =>
  shared ? 'shares the main memory' : `${formatMemory(memory.total)} of its own memory`;
