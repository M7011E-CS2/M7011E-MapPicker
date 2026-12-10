import { join } from 'node:path';
import { DataSource } from 'typeorm';

// Used only by the TypeORM CLI (migration:generate / migration:run).
// The CLI runs on the compiled output, so these globs point at .js files in dist/.
export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  entities: [join(import.meta.dirname, '**/*.entity.js')],
  migrations: [join(import.meta.dirname, 'migrations/*.js')],
});
