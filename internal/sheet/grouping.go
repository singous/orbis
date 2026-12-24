package sheet

func validateGrouping(v View, fields map[string]Field) error {
	if len(v.GroupOrder) > 0 && (v.Kind != "kanban" || v.GroupFieldID == "") {
		return Invalid("仅已分组的看板可以设置列顺序")
	}
	if v.GroupFieldID == "" {
		return nil
	}
	f, ok := fields[v.GroupFieldID]
	if !ok || (v.Kind == "grid" && f.Kind != "select") || !ValidGroup(f, "") {
		return Invalid("当前视图不支持按该字段分组")
	}
	seen := make(map[string]bool, len(v.GroupOrder))
	for _, key := range v.GroupOrder {
		if seen[key] || !ValidGroup(f, key) {
			return Invalid("看板分组值无效或重复")
		}
		seen[key] = true
	}
	return nil
}

// ValidGroup checks stable column keys. Membership on record writes is
// checked separately against the current workspace, as for all person cells.
func ValidGroup(field Field, key string) bool {
	switch field.Kind {
	case "select", "multi_select":
		return key == "" || hasOption(field, key)
	case "person", "created_by", "updated_by":
		return key == "" || ValidID(key)
	case "checkbox":
		return key == "" || key == "true" || key == "false"
	case "rating":
		return key == "" || len(key) == 1 && key[0] >= '0' && key[0] <= '5'
	default:
		return false
	}
}
