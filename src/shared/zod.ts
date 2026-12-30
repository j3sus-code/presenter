/** Import z from here, never from 'zod': the setting must come before the first schema of any file. */
import { z } from 'zod';

// Zod otherwise probes for eval, which the content security policy blocks and logs.
z.config({ jitless: true });

export { z };
