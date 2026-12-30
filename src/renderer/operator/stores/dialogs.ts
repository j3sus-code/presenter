import type { ReactNode } from 'react';
import { create } from 'zustand';
import type { ImportSummary, OpenedDocument } from '@shared/contract';
import type { MediaAsset, Theme } from '@shared/model';

export interface ConfirmOptions { title: string; body: ReactNode; confirm: string; alternative?: string; cancel?: string; danger?: boolean }
export interface PromptOptions { title: string; label: string; initial?: string; confirm: string }
export interface MediaPickOptions { title: string; types: MediaAsset['type'][] }

export interface MusicPickOptions { initial: string[]; confirm: 'play' | 'use' }

export type DialogRequest =
  | { type: 'confirm'; options: ConfirmOptions; resolve: (v: 'confirm' | 'alternative' | null) => void }
  | { type: 'prompt'; options: PromptOptions; resolve: (v: string | null) => void }
  | { type: 'media'; options: MediaPickOptions; resolve: (v: MediaAsset | null) => void }
  | { type: 'music'; options: MusicPickOptions; resolve: (v: string[] | null) => void }
  | { type: 'theme'; options: { title: string; current: string | null }; resolve: (v: Theme | null) => void }
  | { type: 'document'; doc: OpenedDocument } | { type: 'imported'; result: ImportSummary; pictures: boolean }
  | { type: 'new-presentation' } | { type: 'open' } | { type: 'shortcuts' };

export const useDialogs = create<{ stack: DialogRequest[] }>(() => ({ stack: [] }));
export const openDialog = (d: DialogRequest): void => useDialogs.setState((s) => ({ stack: [...s.stack, d] }));
export const closeDialog = (d: DialogRequest): void => useDialogs.setState((s) => ({ stack: s.stack.filter((x) => x !== d) }));

export const choose = (options: ConfirmOptions) => new Promise<'confirm' | 'alternative' | null>((resolve) => openDialog({ type: 'confirm', options, resolve }));
export const confirm = async (options: ConfirmOptions): Promise<boolean> => (await choose(options)) === 'confirm';
export const prompt = (options: PromptOptions) => new Promise<string | null>((resolve) => openDialog({ type: 'prompt', options, resolve }));
export const pickMedia = (options: MediaPickOptions) => new Promise<MediaAsset | null>((resolve) => openDialog({ type: 'media', options, resolve }));
/** Audio files in the order they were chosen. */
export const pickMusic = (options: MusicPickOptions) => new Promise<string[] | null>((resolve) => openDialog({ type: 'music', options, resolve }));
export const pickTheme = (title: string, current: string | null = null) => new Promise<Theme | null>((resolve) => openDialog({ type: 'theme', options: { title, current }, resolve }));
