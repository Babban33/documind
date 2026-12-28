import { z } from 'zod';

/** Zero means that DocuMind chooses a value for this computer. */
const automatic = 0;

export const settingsSchema = z
  .object({
    theme: z.enum(['system', 'light', 'dark']),
    /** Size of text and controls in percent. */
    zoom: z.number().int().min(80).max(200),
    /** Documents processed at the same time. */
    processingConcurrency: z.number().int().min(1).max(4),
    /** Whether folders are watched for changes from the moment they are added. */
    watchNewFolders: z.boolean(),
    keepSearchHistory: z.boolean(),
    /** Two or three letter codes of installed recognition languages. */
    ocrLanguages: z.array(z.string().regex(/^[a-z_]{3,12}$/i)).min(1),
    modelMemoryLimitGb: z.number().min(0).max(512),
    cpuThreads: z.number().int().min(0).max(256),
    device: z.enum(['auto', 'cpu', 'gpu']),
    contextSize: z.number().int().min(0).max(262_144),
    temperature: z.number().min(0).max(1.5),
    /** Whether a reranker model sorts the best search results again. */
    rerankResults: z.boolean(),
    /** Minutes without use before a model leaves memory. */
    unloadAfterMinutes: z.number().int().min(1).max(240),
  })
  .strict();

export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  theme: 'system',
  zoom: 100,
  processingConcurrency: 2,
  watchNewFolders: false,
  keepSearchHistory: true,
  ocrLanguages: ['eng'],
  modelMemoryLimitGb: automatic,
  cpuThreads: automatic,
  device: 'auto',
  contextSize: automatic,
  temperature: 0.2,
  rerankResults: false,
  unloadAfterMinutes: 10,
};
