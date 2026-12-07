import { Matches } from 'class-validator';

/** Route params for /players/:steam64Id/... A Steam64 ID is exactly 17 digits. */
export class Steam64IdParamDto {
  @Matches(/^\d{17}$/, { message: 'steam64Id must be exactly 17 digits' })
  steam64Id: string;
}
