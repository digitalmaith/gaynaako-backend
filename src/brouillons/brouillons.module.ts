import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BrouillonsController } from './brouillons.controller';
import { BrouillonsService } from './brouillons.service';

@Module({
  imports: [ConfigModule],
  controllers: [BrouillonsController],
  providers: [BrouillonsService],
  exports: [BrouillonsService],
})
export class BrouillonsModule {}
