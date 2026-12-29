import {
  MigrationInterface,
  QueryRunner,
} from '@rosen-bridge/extended-typeorm';

export class migration1798260491358 implements MigrationInterface {
  name = 'migration1798260491358';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DELETE FROM "block_entity"
            WHERE "status" <> 'PROCEED'
        `);
    await queryRunner.query(`
            ALTER TABLE "block_entity" DROP COLUMN "status"
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "block_entity"
            ADD COLUMN "status" varchar NOT NULL DEFAULT 'PROCEED'
        `);
  }
}
