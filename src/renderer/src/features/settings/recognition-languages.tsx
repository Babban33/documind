import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import type { Settings } from '@shared/domain/settings';
import { Button, IconButton } from '../../components/button';
import { ErrorState } from '../../components/states';
import { request } from '../../lib/api';

interface RecognitionLanguagesProps {
  selected: string[];
  onChange: (changes: Pick<Settings, 'ocrLanguages'>) => void;
}

/** Chooses the languages that text recognition looks for. */
export function RecognitionLanguages({ selected, onChange }: RecognitionLanguagesProps) {
  const queryClient = useQueryClient();
  const refresh = {
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['languages'] }),
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
      ]),
  };
  const { data: languages = [] } = useQuery({
    queryKey: ['languages'],
    queryFn: () => request('languages.list', {}),
  });
  const add = useMutation({ mutationFn: () => request('languages.choose', {}), ...refresh });
  const remove = useMutation({
    mutationFn: (code: string) => request('languages.remove', { code }),
    ...refresh,
  });
  const error = add.error ?? remove.error;
  // Without any language, nothing could be recognised.
  const isOnly = (code: string) => selected.length === 1 && selected[0] === code;

  return (
    <fieldset className="py-3">
      <legend className="float-left font-medium">Languages in scans and images</legend>
      <div className="clear-both flex flex-col gap-3">
        <p className="max-w-prose text-text-muted">
          Choose only the languages that you need, because each one makes recognition slower. A
          change applies to documents that you add or process again. To add a language, choose its
          file from the Tesseract project, for example deu.traineddata.
        </p>
        {error && <ErrorState error={error} />}
        <ul className="flex flex-col gap-1">
          {languages.map(({ code, name, builtIn }) => (
            <li key={code} className="flex h-8 items-center gap-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={selected.includes(code)}
                  disabled={isOnly(code)}
                  onChange={(event) =>
                    onChange({
                      ocrLanguages: event.target.checked
                        ? [...selected, code]
                        : selected.filter((other) => other !== code),
                    })
                  }
                />
                {name}
              </label>
              {!builtIn && (
                <IconButton label={`Remove ${name}`} onClick={() => remove.mutate(code)}>
                  <Trash2 size={15} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
        <Button className="self-start" onClick={() => add.mutate()} disabled={add.isPending}>
          <Plus size={16} aria-hidden />
          Add language file
        </Button>
      </div>
    </fieldset>
  );
}
