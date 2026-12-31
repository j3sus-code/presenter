/** The complete IPC allow-list. Nothing outside this file is reachable from a renderer. */
export const CHANNELS = [
  'app.info', 'app.recents', 'app.openUserGuide', 'app.toggleFullscreen', 'app.zoom', 'app.quit', 'app.minimize',
  'settings.get', 'settings.update',
  'songs.list', 'songs.names', 'songs.get', 'songs.save', 'songs.remove', 'songs.setFavorite', 'songs.toPlaylist', 'songs.createPresentation', 'songs.import', 'songs.export',
  'bible.translations', 'bible.books', 'bible.chapter', 'bible.search', 'bible.resolve', 'bible.createPresentation', 'bible.toPlaylist', 'bible.saved', 'bible.setFavorite', 'bible.clearHistory', 'bible.importTranslation', 'bible.removeTranslation',
  'presentations.list', 'presentations.get', 'presentations.create', 'presentations.save', 'presentations.duplicate', 'presentations.remove', 'presentations.applyTheme', 'presentations.export', 'presentations.toPlaylist',
  'themes.list', 'themes.save', 'themes.duplicate', 'themes.remove', 'themes.export', 'themes.import',
  'media.list', 'media.import', 'media.importPaths', 'media.update', 'media.remove', 'media.usage', 'media.collections', 'media.saveCollection', 'media.removeCollection', 'media.toPlaylist',
  'announcements.list', 'announcements.save', 'announcements.remove', 'announcements.toPlaylist',
  'services.list', 'services.get', 'services.save', 'services.duplicate', 'services.remove', 'services.export', 'services.import', 'services.toPlaylist',
  'live.state', 'live.command', 'live.displays', 'live.selectDisplay', 'live.openOutput', 'live.closeOutput', 'live.setFullscreen', 'live.identifyDisplays', 'live.previousSession', 'live.resumeSession', 'live.discardSession',
  'overlay.showMessage', 'overlay.clearMessage',
  'timers.start', 'timers.pause', 'timers.resume', 'timers.add', 'timers.stop',
  'music.state', 'music.play', 'music.toggle', 'music.next', 'music.previous', 'music.seek', 'music.setVolume', 'music.setRepeat', 'music.fadeOut', 'music.stop',
  'documents.open', 'documents.import', 'documents.cancel',
  'network.status', 'network.newCode', 'network.pageLink', 'network.removeDevice', 'network.removeAllDevices',
  'sharing.status', 'sharing.choose', 'sharing.join', 'sharing.leave', 'sharing.syncNow', 'sharing.setComputerName', 'sharing.answerDeletions', 'sharing.dismissConflict',
  'backup.list', 'backup.create', 'backup.validate', 'backup.restore', 'backup.restoreFromFile', 'backup.remove', 'backup.saveCopy',
] as const;
export type Channel = (typeof CHANNELS)[number];

export const EVENTS = ['live.state', 'live.displays', 'live.mediaProgress', 'music.state', 'documents.progress', 'network.status', 'sharing.status', 'data.changed', 'media.importProgress'] as const;
export type EventName = (typeof EVENTS)[number];

/** Used only by the hidden window that turns PDF pages into pictures. */
export const PDF_CHANNELS = { ready: 'pdf.ready', job: 'pdf.job', page: 'pdf.page', done: 'pdf.done' } as const;

/** Used only by the hidden window that plays background music. */
export const PLAYER_CHANNELS = { ready: 'player.ready', command: 'player.command', report: 'player.report' } as const;

/** Used only by the audience window's own minimal preload. */
export const OUTPUT_CHANNELS = { ready: 'output.ready', frame: 'output.frame', progress: 'output.progress', identify: 'output.identify' } as const;
