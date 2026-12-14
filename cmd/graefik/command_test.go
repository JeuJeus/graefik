package main

import "testing"

func TestParseCommand(t *testing.T) {
	tests := map[string]struct {
		args    []string
		want    command
		wantErr bool
	}{
		"no argument serves":       {args: nil, want: commandServe},
		"export-snapshot exports":  {args: []string{"export-snapshot"}, want: commandExportSnapshot},
		"an unknown command fails": {args: []string{"export-snapshots"}, wantErr: true},
		"extra arguments fail":     {args: []string{"export-snapshot", "x"}, wantErr: true},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			got, err := parseCommand(tt.args)

			if (err != nil) != tt.wantErr || got != tt.want {
				t.Errorf("parseCommand(%q) = %v, %v; want %v, error %t", tt.args, got, err, tt.want, tt.wantErr)
			}
		})
	}
}
