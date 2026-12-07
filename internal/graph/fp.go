package graph

// mapSlice returns a new slice with f applied to each element of xs.
func mapSlice[T, U any](xs []T, f func(T) U) []U {
	out := make([]U, 0, len(xs))
	for _, x := range xs {
		out = append(out, f(x))
	}
	return out
}

// filter returns a new slice with the elements of xs for which keep is true.
func filter[T any](xs []T, keep func(T) bool) []T {
	var out []T
	for _, x := range xs {
		if keep(x) {
			out = append(out, x)
		}
	}
	return out
}

// unique returns xs without duplicates, keeping the first occurrence of each.
func unique[T comparable](xs []T) []T {
	seen := make(map[T]bool, len(xs))
	return filter(xs, func(x T) bool {
		if seen[x] {
			return false
		}
		seen[x] = true
		return true
	})
}

// flatMap applies f to each element of xs and concatenates the results in order.
func flatMap[T, U any](xs []T, f func(T) []U) []U {
	var out []U
	for _, x := range xs {
		out = append(out, f(x)...)
	}
	return out
}
