import { Module } from '@nestjs/common';
import { SearchPlaces } from '../application/search-places.js';
import { GzipCityFile } from '../infrastructure/gzip-city-file.js';
import { PlacesController } from './places.controller.js';

/**
 * Wiring only: GET /places (SessionGuard comes from the global identity module). The api process
 * only. The city file is read on the first search and kept in memory.
 */
@Module({
  controllers: [PlacesController],
  providers: [{ provide: SearchPlaces, useFactory: () => new SearchPlaces(new GzipCityFile()) }],
})
export class PlacesModule {}
