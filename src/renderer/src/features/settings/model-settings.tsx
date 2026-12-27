import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, LoaderCircle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  type AddModelsResult,
  type ModelItem,
  type ModelKind,
  modelKinds,
} from '@shared/domain/models';
import type { Input } from '@shared/ipc/contract';
import { Button, IconButton } from '../../components/button';
import { ConfirmDialog } from '../../components/dialog';
import { Menu } from '../../components/menu';
import { ErrorState, LoadingState } from '../../components/states';
import { request } from '../../lib/api';
import { formatMemory, formatNumber, formatSize } from '../../lib/format';

const kinds: Record<ModelKind, { title: string; purpose: string; example: string }> = {
  llm: {
    title: 'Language model',
    purpose: 'Answers questions and writes summaries.',
    example: 'Qwen3.5-2B-Q4_K_M.gguf (1.3 GB). With 16 GB of memory or more, the 4B version.',
  },
  embedding: {
    title: 'Embedding model',
    purpose: 'Finds passages by their meaning. Without it, search looks only for words.',
    example: 'nomic-embed-text-v1.5.Q8_0.gguf (146 MB).',
  },
  reranker: {
    title: 'Reranking model',
    purpose: 'Optional. Puts the best passages first, but makes search slower.',
    example: 'bge-reranker-v2-m3-Q4_K_M.gguf (438 MB).',
  },
};

const problems: Record<Exclude<ModelItem['state'], 'fits'>, string> = {
  missing: 'The file was moved, changed or deleted. Add it again.',
  'too-large': 'Needs more memory than DocuMind may use on this computer.',
  'memory-low': 'Needs more memory than is free now. Close other applications.',
};

/** Adds, chooses and removes the model files. */
export function ModelSettings() {
  const queryClient = useQueryClient();
  const refresh = {
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['models'] }),
  };
  const {
    data: models,
    error,
    refetch,
  } = useQuery({
    queryKey: ['models'],
    queryFn: () => request('models.list', {}),
  });
  const add = useMutation({
    mutationFn: (input: Input<'models.choose'>) => request('models.choose', input),
    ...refresh,
  });
  const choose = useMutation({
    mutationFn: (modelId: number) => request('models.setDefault', { modelId }),
    ...refresh,
  });
  const remove = useMutation({
    mutationFn: (modelId: number) => request('models.remove', { modelId }),
    ...refresh,
  });
  const [removing, setRemoving] = useState<ModelItem>();
  const failure = add.error ?? choose.error ?? remove.error;

  return (
    <section aria-labelledby="models-title" className="flex flex-col gap-4 py-3">
      <header className="flex items-start justify-between gap-8">
        <div className="max-w-prose">
          <h2 id="models-title" className="font-medium">
            Models
          </h2>
          <p className="text-text-muted">
            Models are files in the GGUF format that run on this computer. DocuMind never downloads
            them. Get them from a site that you trust, such as huggingface.co, or copy them from
            another computer.
          </p>
        </div>
        <Menu
          items={[
            {
              label: 'Use files where they are',
              onSelect: () => add.mutate({ from: 'file', copy: false }),
            },
            {
              label: 'Use all models in a folder',
              onSelect: () => add.mutate({ from: 'folder', copy: false }),
            },
            {
              label: 'Copy files into DocuMind',
              onSelect: () => add.mutate({ from: 'file', copy: true }),
            },
          ]}
        >
          <Button disabled={add.isPending}>
            {add.isPending && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
            {add.isPending ? 'Checking files' : 'Add models'}
            {!add.isPending && <ChevronDown size={16} aria-hidden />}
          </Button>
        </Menu>
      </header>
      {failure && <ErrorState error={failure} />}
      {add.data && <AddResult result={add.data} />}
      {error && <ErrorState error={error} onRetry={() => void refetch()} />}
      {!models && !error && <LoadingState />}
      {models &&
        modelKinds.map((kind) => (
          <ModelGroup
            key={kind}
            kind={kind}
            models={models.filter((model) => model.kind === kind)}
            onChoose={(id) => choose.mutate(id)}
            onRemove={setRemoving}
          />
        ))}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          action="Remove model"
          onConfirm={() => remove.mutate(removing.id)}
          onClose={() => setRemoving(undefined)}
        >
          {removing.managed
            ? 'This deletes the copy that DocuMind made. Your original file is not changed.'
            : 'DocuMind stops using the file but does not delete it.'}
        </ConfirmDialog>
      )}
    </section>
  );
}

function AddResult({ result: { added, rejected } }: { result: AddModelsResult }) {
  return (
    <div role="status">
      {added.length > 0 && <p>Added {added.join(', ')}.</p>}
      {added.length + rejected.length === 0 && <p>There are no GGUF files in this folder.</p>}
      {rejected.map(({ name, message }) => (
        <p key={name} className="text-danger">
          {name}: {message}
        </p>
      ))}
    </div>
  );
}

interface ModelGroupProps {
  kind: ModelKind;
  models: ModelItem[];
  onChoose: (id: number) => void;
  onRemove: (model: ModelItem) => void;
}

function ModelGroup({ kind, models, onChoose, onRemove }: ModelGroupProps) {
  const { title, purpose, example } = kinds[kind];
  const chosen = models.find((model) => model.isDefault);
  const alternative = models.find((model) => model.state === 'fits');
  return (
    <fieldset className="rounded-lg border border-border px-4 py-3">
      <legend className="float-left font-medium">{title}</legend>
      <p className="clear-both text-text-muted">{purpose}</p>
      {models.length === 0 && <p className="mt-1">None added. For example: {example}</p>}
      <ul className="flex flex-col">
        {models.map((model) => (
          <li key={model.id} className="flex items-start gap-3 pt-2">
            <label className="flex min-w-0 grow items-start gap-2">
              <input
                type="radio"
                name={`model-${kind}`}
                className="mt-1 accent-primary"
                checked={model.isDefault}
                onChange={() => onChoose(model.id)}
              />
              <span className="min-w-0">
                <span className="block wrap-anywhere">{model.name}</span>
                <span className="block text-text-muted">{describe(model)}</span>
                {model.state !== 'fits' && (
                  <span className="block text-danger">{problems[model.state]}</span>
                )}
              </span>
            </label>
            <IconButton label={`Remove ${model.name}`} onClick={() => onRemove(model)}>
              <Trash2 size={15} />
            </IconButton>
          </li>
        ))}
      </ul>
      {chosen && chosen.state !== 'fits' && alternative && (
        <Button className="mt-2" onClick={() => onChoose(alternative.id)}>
          Use {alternative.name} instead
        </Button>
      )}
    </fieldset>
  );
}

function describe({ size, memory, contextLength, license, managed }: ModelItem): string {
  return [
    `${formatSize(size)} file`,
    `needs ${formatMemory(memory)} of memory`,
    contextLength && `up to ${formatNumber(contextLength)} tokens`,
    license ? `licence ${license}` : 'licence not stated',
    managed && 'copied into DocuMind',
  ]
    .filter(Boolean)
    .join(', ');
}
