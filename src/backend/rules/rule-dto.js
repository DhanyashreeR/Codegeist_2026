/**
 * Convert the persisted KVS record to the public rule shape used by both the
 * Forge UI resolver and the EC2-facing web trigger. The relativeSubfolder
 * fallback keeps rules created by the former base-path/subfolder model
 * readable until an administrator replaces it with a complete export path.
 */
export function ruleToDto(rule) {
  const { ruleId, relativeSubfolder, deletedAt: _deletedAt, ...fields } = rule;
  return {
    ...fields,
    destinationId: fields.destinationId || 'ACA_ARCHIVE',
    exportPath: fields.exportPath || relativeSubfolder || '',
    id: ruleId,
  };
}
