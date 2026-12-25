/** Sklo vlastního auta se v první osobě nekreslí; ostatní vozy i vnější pohled je zachovají. */
export function showCarGlass(isCurrent: boolean, firstPerson: boolean): boolean {
  return !(isCurrent && firstPerson);
}
