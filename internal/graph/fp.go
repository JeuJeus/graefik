package graph

// mapSlice returns a new slice with f applied to each element of xs.
func mapSlice[T, U any](xs []T, f func(T) U) []U {
	out := make([]U, 0, len(xs))
	for _, x := range xs {
		out = append(out, f(x))
	}
	return out
}

// flatMap applies f to each element of xs and concatenates the results in order.
func flatMap[T, U any](xs []T, f func(T) []U) []U {
	var out []U
	for _, x := range xs {
		out = append(out, f(x)...)
	}
	return out
}
