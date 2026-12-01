import { describe, it, expect } from 'vitest';
import { shortProjectName, cleanProjectName } from '../projectName';

describe('cleanProjectName', () => {
  it('quita el SO y el prefijo duplicado cuando falta el ":"', () => {
    expect(cleanProjectName('Jenna Huhn[12795] Jenna Huhn - ADD ON', '12795')).toBe('Jenna Huhn - ADD ON');
    expect(cleanProjectName('Helene Hendricks[13102] Helene Hendricks - Laundry', 13102)).toBe('Helene Hendricks - Laundry');
  });

  it('deja intacto el formato normal "Cliente:[SO] Nombre"', () => {
    expect(cleanProjectName('Chris Jaensch:[12112] Chris Jaensch', '12112')).toBe('Chris Jaensch:[12112] Chris Jaensch');
  });

  it('no toca nombres sin el SO de la fila', () => {
    expect(cleanProjectName('Perez Residence', '12000')).toBe('Perez Residence');
    expect(cleanProjectName('Smith[999] Kitchen', '12000')).toBe('Smith[999] Kitchen');
    expect(cleanProjectName('Perez Residence', '')).toBe('Perez Residence');
  });

  it('prefijo distinto: conserva ambas partes sin el SO', () => {
    expect(cleanProjectName('Smith[12001] Kitchen', '12001')).toBe('Smith Kitchen');
    expect(cleanProjectName('[12001] Kitchen', '12001')).toBe('Kitchen');
    expect(cleanProjectName(undefined, '1')).toBe('');
  });
});

describe('shortProjectName', () => {
  it('recorta el sufijo ":[SO] ..." que trae la columna Name del sheet', () => {
    expect(shortProjectName('Chris Jaensch:[12112] Chris Jaensch')).toBe('Chris Jaensch');
    expect(shortProjectName('Brian Wille:[12389] Wille Residence')).toBe('Brian Wille');
  });

  it('deja intacto un nombre sin dos puntos', () => {
    expect(shortProjectName('Perez Residence')).toBe('Perez Residence');
  });

  it('trimea espacios alrededor', () => {
    expect(shortProjectName('  Perez : Master Closet')).toBe('Perez');
  });

  // PapaParse devuelve number para celdas puramente numéricas.
  it('nunca lanza con undefined, null o number', () => {
    expect(shortProjectName(undefined)).toBe('');
    expect(shortProjectName(null)).toBe('');
    expect(shortProjectName(12480)).toBe('12480');
    expect(shortProjectName(0)).toBe('0');
  });
});
