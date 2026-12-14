import { join } from 'node:path';
import { DataSource } from 'typeorm';

// Used only by the TypeORM CLI (migration:generate / migration:run).
// The CLI runs on the compiled output, so these globs point at .js files in dist/.
export default new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [join(import.meta.dirname, '**/*.entity.js')],
  migrations: [join(import.meta.dirname, 'migrations/*.js')],
});
